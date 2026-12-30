import { createHash } from "node:crypto";
import type { SyncTopic } from "@repo/database/sync/notification";
import { Clock, Duration, Effect, Option } from "effect";
import { LaneCaller, LookLane } from "../sync/lane.js";
import type { LookGate } from "../sync/tail.js";
import { type AnyWake, Sync } from "../sync/watch.js";

const CURSOR_CHARS = 32;

export interface CursorStamp {
  readonly id: string;
  readonly revision: number;
  readonly status: string;
  readonly updatedAt: number;
  readonly touched?: number;
  readonly unread?: boolean;
  readonly waitsOn?: string;
}

export function cursorOf(stamps: readonly CursorStamp[]): string {
  const standing = stamps
    .map((stamp) => [
      stamp.id,
      stamp.revision,
      stamp.status,
      stamp.updatedAt,
      ...(stamp.touched === undefined ? [] : [stamp.touched]),
      ...(stamp.unread === undefined ? [] : [stamp.unread]),
      ...(stamp.waitsOn === undefined ? [] : [stamp.waitsOn]),
    ])
    .toSorted(([a], [b]) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0));

  return createHash("sha256").update(JSON.stringify(standing)).digest("hex").slice(0, CURSOR_CHARS);
}

export interface Held<A> {
  readonly read: A;
  readonly txids: readonly string[];
  readonly heardAt: Option.Option<number>;
}

type ClockEdge<A> = (read: A) => number | undefined;

const NO_CLOCK_EDGE: ClockEdge<unknown> = () => undefined;

const NO_TXIDS: readonly string[] = [];

export interface Holding<A> extends Held<A> {
  readonly moved: boolean;
}

const IGNORE_STANDING = () => undefined;

interface HeldBack<A> {
  readonly holds: (standing: A) => boolean;
  readonly released: (ownWake: boolean) => Effect.Effect<boolean>;
}

const NEVER_HELD_BACK: HeldBack<unknown> = {
  holds: () => false,
  released: () => Effect.succeed(true),
};

const UNGATED: Effect.Effect<Option.Option<LookGate>> = Effect.succeedNone;

function heldWhile<A, E, R>(
  read: Effect.Effect<A, E, R>,
  moved: (read: A) => boolean,
  topics: readonly SyncTopic[],
  poll: Duration.Duration,
  hold: Duration.Duration,
  edge: ClockEdge<A>,
  stood: (standing: A) => void,
  gated: Effect.Effect<Option.Option<LookGate>> = UNGATED,
  heldBack: HeldBack<A> = NEVER_HELD_BACK,
): Effect.Effect<Option.Option<Held<A>>, E, R> {
  const again = Effect.withTracerEnabled(read, false);

  return Effect.scoped(
    Effect.gen(function* () {
      const watch = yield* (yield* Sync).watch(topics, poll);
      const gate = yield* gated;
      const lane = yield* LookLane;
      const caller = yield* Effect.serviceOption(LaneCaller);
      const viewer = Option.flatMap(caller, ({ userId }) => userId);
      const woken = new Set<string>();
      let heardAt = Option.none<number>();
      let anyNext = yield* watch.nextOfAny;
      let standing = yield* read;
      stood(standing);

      while (!moved(standing)) {
        const at = edge(standing);
        const holds = heldBack.holds(standing);

        const next = holds
          ? anyNext
          : Effect.map(watch.next, (txids): AnyWake => ({ txids, own: true }));

        const wait =
          at === undefined
            ? Effect.map(next, Option.some)
            : Effect.flatMap(Clock.currentTimeMillis, (now) =>
                Effect.timeoutOption(next, Duration.millis(Math.max(0, at - now))),
              );

        const wake = yield* wait;
        const heard = Option.map(wake, ({ txids }) => txids);
        anyNext = yield* watch.nextOfAny;

        for (const txid of Option.getOrElse(heard, () => NO_TXIDS)) woken.add(txid);
        heardAt = Option.isSome(heard) ? yield* watch.heardAt : Option.none();

        if (Option.isSome(heard) && Option.isSome(gate) && (yield* gate.value.unmoved(heard.value)))
          continue;

        if (holds && !(yield* heldBack.released(Option.exists(wake, ({ own }) => own)))) continue;
        standing = yield* lane.woken(
          again,
          Option.getOrElse(heard, () => NO_TXIDS),
          viewer,
        );
        stood(standing);
      }

      return { read: standing, txids: [...woken], heardAt };
    }),
  ).pipe(Effect.timeoutOption(hold));
}

export function heldUntil<A, E, R>(
  read: Effect.Effect<A, E, R>,
  moved: (read: A) => boolean,
  topics: readonly SyncTopic[],
  poll: Duration.Duration,
  hold: Duration.Duration,
  edge: ClockEdge<A> = NO_CLOCK_EDGE,
): Effect.Effect<Option.Option<Held<A>>, E, R> {
  return heldWhile(read, moved, topics, poll, hold, edge, IGNORE_STANDING);
}

export function heldOrStanding<A, E, R>(
  read: Effect.Effect<A, E, R>,
  moved: (read: A) => boolean,
  topics: readonly SyncTopic[],
  poll: Duration.Duration,
  hold: Duration.Duration,
  gated: Effect.Effect<Option.Option<LookGate>> = UNGATED,
  heldBack: HeldBack<A> = NEVER_HELD_BACK,
): Effect.Effect<Holding<A>, E, R> {
  return Effect.suspend(() => {
    let last = Option.none<A>();

    const standingOf = (standing: A): Holding<A> => ({
      read: standing,
      moved: moved(standing),
      txids: NO_TXIDS,
      heardAt: Option.none(),
    });

    const held = heldWhile(
      read,
      moved,
      topics,
      poll,
      hold,
      NO_CLOCK_EDGE,
      (standing) => {
        last = Option.some(standing);
      },
      gated,
      heldBack,
    );

    return Effect.flatMap(held, (woken) => {
      if (Option.isSome(woken)) return Effect.succeed({ ...woken.value, moved: true });

      return Option.match(last, {
        onSome: (standing) => Effect.succeed(standingOf(standing)),
        onNone: () => Effect.map(Effect.withTracerEnabled(read, false), standingOf),
      });
    });
  });
}

export function heldUntilMoved<E, R>(
  stamps: Effect.Effect<readonly CursorStamp[], E, R>,
  after: string,
  topics: readonly SyncTopic[],
  poll: Duration.Duration,
  hold: Duration.Duration,
): Effect.Effect<void, E, R> {
  return Effect.asVoid(
    heldUntil(stamps, (standing) => cursorOf(standing) !== after, topics, poll, hold),
  );
}
