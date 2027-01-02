import type { SyncTopic } from "@repo/database/sync/notification";
import type { LiveSocketWake } from "@repo/features/live-wire";
import { Context, Effect, Exit, Queue, Scope } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { SyncService, SyncWatch } from "../sync/watch.js";
import { LIVE_POLL_HOLD } from "./live-parts.js";

const MAXIMUM_WATCHES = 64;

type WatchTopics = (topics: readonly SyncTopic[]) => Effect.Effect<void>;

export const AdmittedTopics = Context.Reference<WatchTopics | undefined>(
  "@repo/service/AdmittedTopics",
  { defaultValue: () => undefined },
);

interface SlotWoken {
  readonly slot: number;
  readonly standing: Scope.Closeable;
  readonly txids: readonly string[];
}

interface OpenedWatch {
  readonly admitted: WatchTopics;
  readonly answered: (status: number) => Effect.Effect<void>;
}

export interface LiveWatches {
  readonly open: (slot: number) => Effect.Effect<OpenedWatch | undefined>;
  readonly unwatch: (slot: number) => Effect.Effect<void>;
}

function wakeOf(woken: readonly SlotWoken[]): LiveSocketWake {
  const wake = woken.map(({ slot }) => slot);

  const x = woken
    .flatMap(({ txids }) => txids)
    .toSorted((a, b) => Number(a) - Number(b))
    .at(-1);

  return x === undefined ? { wake } : { wake, x };
}

export const liveWatches = Effect.fnUntraced(function* (
  sync: SyncService,
  send: (wake: LiveSocketWake) => Effect.Effect<void>,
): Effect.fn.Return<LiveWatches, never, Scope.Scope> {
  const connection = yield* Effect.scope;
  const slots = new Map<number, Scope.Closeable>();
  const heard = yield* Queue.unbounded<SlotWoken>();

  const unwatch = (slot: number) =>
    Effect.suspend(() => {
      const standing = slots.get(slot);
      slots.delete(slot);

      return standing === undefined ? Effect.void : Scope.close(standing, Exit.void);
    });

  const pushed = Effect.gen(function* () {
    yield* Queue.peek(heard);
    yield* Effect.yieldNow;

    const woken = (yield* Queue.takeAll(heard)).filter(
      ({ slot, standing }) => slots.get(slot) === standing,
    );

    if (woken.length === 0) return;
    yield* Effect.forEach(woken, ({ slot }) => unwatch(slot), { discard: true });
    yield* send(wakeOf(woken));
  });

  yield* Effect.forkScoped(Effect.forever(pushed));

  const open = Effect.fnUntraced(function* (slot: number) {
    yield* unwatch(slot);

    if (slots.size >= MAXIMUM_WATCHES) return undefined;
    const standing = yield* Scope.fork(connection);
    slots.set(slot, standing);
    let watch: SyncWatch | undefined;

    return {
      admitted: (topics) =>
        sync.watch(topics, LIVE_POLL_HOLD.LOOK, { awaitListener: false }).pipe(
          Scope.provide(standing),
          Effect.tap((stood) =>
            Effect.sync(() => {
              watch = stood;
            }),
          ),
          Effect.asVoid,
        ),
      answered: (status) =>
        Effect.suspend(() => {
          if (slots.get(slot) !== standing) return Effect.void;

          if (watch === undefined || status !== HOSTED_HTTP_STATUS.OK) return unwatch(slot);

          return watch.next.pipe(
            Effect.flatMap((txids) => Queue.offer(heard, { slot, standing, txids })),
            Effect.forkIn(standing),
            Effect.asVoid,
          );
        }),
    } satisfies OpenedWatch;
  });

  return { open, unwatch };
});
