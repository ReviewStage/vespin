import { keepIdentity } from "@repo/wire";
import { Effect, FiberSet, type Scope } from "effect";
import type { AppHostRead, AppHostReads } from "../app-state.js";
import { accountKeyOf } from "../app-state-reads.js";
import type { ActPortClient, LiveReadEvent, PortActKind } from "../contract/index.js";
import { defectReported } from "../defect-reported.js";
import { followStream, type OpenedStream } from "../follow-stream.js";
import type { InboxRowsSource } from "../inbox-rows.js";
import type { KeptFollow } from "../kept-now.js";
import { RECENT_READS } from "../live-collection.js";
import type {
  HostReadTransport,
  LiveReadAsked,
  LiveReadName,
  LiveReadSource,
} from "../read-transport.js";
import { sharedFollows } from "../shared-follows.js";
import type { AppStateStore } from "./app-state-store.js";
import { stateReads, type WindowState } from "./state-reads.js";

interface PortTransportDependencies {
  readonly acts: ActPortClient;
  readonly state: AppStateStore | WindowState;
  readonly inboxRows: InboxRowsSource;
  readonly report: (message: string) => void;
}

function openFollow(acts: ActPortClient, follow: KeptFollow): Promise<OpenedStream<unknown>> {
  // SAFETY: a follow is opened with its own key, by `KeptFollow`'s mapping.
  const open = acts[follow.kind] as (key: KeptFollow["key"]) => Promise<OpenedStream<unknown>>;

  return open(follow.key);
}

function askRetry(acts: ActPortClient, retry: PortActKind, key: KeptFollow["key"]): Promise<void> {
  // SAFETY: a follow's Try again takes the follow's own key, by `LiveRetryKind`.
  const ask = acts[retry] as (key: KeptFollow["key"]) => Promise<void>;

  return ask(key);
}

export function portTransport({
  acts,
  state,
  inboxRows,
  report,
}: PortTransportDependencies): Effect.Effect<HostReadTransport, never, Scope.Scope> {
  return Effect.gen(function* () {
    const fibers = yield* FiberSet.make<void>();
    const run = yield* FiberSet.runtime(fibers)();
    const { rows, shell, staged, taskList, whenMoved, window } = yield* stateReads(state, report);

    const streamed = new Map<string, unknown>();
    const recent = new Map<string, LiveReadEvent>();
    const reopened = new Map<string, LiveReadEvent>();

    const accountNow = () => {
      const now = window.snapshot();

      return now === undefined ? undefined : `${accountKeyOf(now)} `;
    };

    yield* Effect.acquireRelease(
      Effect.sync(() =>
        window.subscribe(
          whenMoved(accountNow, () => {
            recent.clear();
            reopened.clear();
          }),
        ),
      ),
      (unhear) => Effect.sync(unhear),
    );

    const answerOf = (key: string): LiveReadEvent | undefined => {
      // SAFETY: a follow's stream yields its own events, by `followProcedureOf`.
      const event = streamed.get(key) as LiveReadEvent | undefined;

      if (!reopened.has(key)) return event;
      const hostAnswered = event?.read?.rows !== undefined || event?.read?.failed === true;

      if (!hostAnswered) return undefined;
      reopened.delete(key);

      return event;
    };

    const keepRecent = (key: string) => {
      const event = answerOf(key) ?? reopened.get(key);
      reopened.delete(key);

      if (event === undefined) return;
      const account = accountNow();

      if (event.read?.rows === undefined || account === undefined || !key.startsWith(account))
        return;
      // SAFETY: this is the event's own read, under its own slice.
      recent.set(key, { ...event, read: { ...event.read, kept: true } } as LiveReadEvent);
      const [oldest] = recent.keys();

      if (recent.size > RECENT_READS && oldest !== undefined) recent.delete(oldest);
    };

    const holdFollow = sharedFollows(
      (open, take) => {
        const held = run(
          defectReported(followStream(open, take), "a host read's follow failed", report),
        );

        return () => held.interruptUnsafe();
      },
      streamed,
      keepRecent,
    );

    const liveRead = <Read extends LiveReadName>(
      read: Read,
      { ids, follow, rests }: LiveReadAsked<Read>,
    ): LiveReadSource<AppHostReads[Read]> => {
      const stored = rows(read, ids);
      const followed = rests === true ? undefined : follow;
      const askedKey = JSON.stringify([followed?.kind, followed?.key]);

      const followKey = () => {
        const account = accountNow();

        return account === undefined ? undefined : `${account}${askedKey}`;
      };

      const readNow = (): AppHostRead<AppHostReads[Read]> | undefined => {
        const key = followKey();

        if (followed === undefined || key === undefined || staged()) {
          return stored.snapshot();
        }

        const live = answerOf(key);

        if (live?.slice === read) {
          // SAFETY: an event names its slice, and carries that slice's read at the follow's own key.
          return live.read as AppHostRead<AppHostReads[Read]> | undefined;
        }

        const now = stored.snapshot();
        const last = reopened.get(key) ?? recent.get(key);

        if (now !== undefined || last?.slice !== read) return now;

        // SAFETY: an event names its slice, and carries that slice's read at the follow's own key.
        return last.read as AppHostRead<AppHostReads[Read]>;
      };

      let answered = readNow();
      let drawn = answered;

      const snapshot = (): AppHostRead<AppHostReads[Read]> | undefined => {
        const now = readNow();

        if (now === answered) return drawn;
        answered = now;
        drawn = keepIdentity(drawn, now);

        return drawn;
      };

      return {
        snapshot,
        subscribe: (listener) => {
          if (followed === undefined) return stored.subscribe(listener);
          const hear = whenMoved(snapshot, listener);

          const hold = (key: string | undefined) => {
            if (key === undefined) return () => undefined;
            const last = recent.get(key);

            if (last !== undefined) {
              recent.delete(key);
              reopened.set(key, last);
            }

            return holdFollow(key, () => openFollow(acts, followed), hear);
          };

          let heldFor = followKey();
          let release = hold(heldFor);

          const unhear = window.subscribe(() => {
            const key = followKey();

            if (key !== heldFor) {
              heldFor = key;
              release();
              release = hold(key);
            }

            hear();
          });

          return () => {
            unhear();
            release();
          };
        },
        retry: async () => {
          if (follow?.retry !== undefined) await askRetry(acts, follow.retry, follow.key);
        },
      };
    };

    return { liveRead, taskList, inboxRows, shell };
  });
}
