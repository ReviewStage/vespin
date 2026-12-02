import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { LIVE_POLL_URL, LIVE_SIGNED_OUT, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { ForegroundClock } from "@repo/runtime/effect";
import { testForegroundClock } from "@repo/runtime/testing";
import { Deferred, Duration, Effect, Exit, Fiber, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  confirmWrite,
  decodedLiveRows,
  followTakingRows,
  liveRows,
  type SealedRead,
  type TxWait,
} from "./live-follow.js";
import { polledLive } from "./testing/polled-live.js";

/**
 * A read followed over the service's held poll hands on its first answer's
 * rows, then polls past where they stood, handing on each answer that moved;
 * a poll that fails is asked again on a jittered backoff and says the rows
 * may be behind; a read refused as signed out ends. Once an answer carries
 * the snapshots its parts were read at, or the txids of the writes that
 * woke it, the read hands a wait a write is confirmed on.
 */

/** Every step the read has to take, taken. */
const settled = Effect.repeat(
  Effect.andThen(
    Effect.yieldNow,
    Effect.promise(() => Promise.resolve()),
  ),
  { times: 20 },
);

type Part = "left" | "right";

/** A part as the service answers it polled, named by its part. */
function sealed(part: Part): SealedLiveQueryWire {
  return { capability: LIVE_POLL_URL, queryFingerprint: `fingerprint-${part}`, expiresAt: 0 };
}

/** A read as the service answers it polled: each part's rows inline under a digest of them, or the digest alone where nothing moved, the txids of the writes that woke it where any did, and the snapshot each part was read at where given. */
function polledRead(
  left: readonly unknown[] | undefined,
  digest: string,
  txids?: readonly string[],
  snapshots?: Readonly<Record<Part, string>>,
): SealedRead<Part> {
  const part = (name: Part, rows: readonly unknown[] | undefined) => ({
    ...sealed(name),
    digest: `${name}-${digest}`,
    ...(rows === undefined ? undefined : { rows }),
    ...(txids === undefined ? undefined : { txids }),
    ...(snapshots === undefined ? undefined : { snapshot: snapshots[name] }),
  });

  return {
    url: LIVE_POLL_URL,
    queries: {
      left: part("left", left),
      right: part("right", left === undefined ? undefined : []),
    },
  };
}

it.effect(
  "a read answered polled hands on its first rows, then polls past where they stood, handing on each answer that moved and none that did not",
  () =>
    Effect.gen(function* () {
      const asked: (string | undefined)[] = [];
      const answers = [polledRead([{ id: "b" }], "2"), polledRead(undefined, "2")];
      const rows: unknown[] = [];

      const following = yield* Effect.forkChild(
        Stream.runForEach(
          liveRows<Part>(
            {
              poll: (after) =>
                Effect.sync(() => {
                  asked.push(after);

                  return answers.shift() ?? polledRead(undefined, "2");
                }),
            },
            polledRead([{ id: "a" }], "1"),
          ),
          (whole) => Effect.sync(() => void rows.push(whole)),
        ),
      );

      yield* settled;
      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;
      assert.deepEqual(rows, [
        { left: [{ id: "a" }], right: [] },
        { left: [{ id: "b" }], right: [] },
      ]);
      assert.deepEqual(asked.slice(0, 3), ["left-1,right-1", "left-2,right-2", "left-2,right-2"]);
      yield* Fiber.interrupt(following);
    }),
);

/** A read whose `left` part the reader follows by cursor: its rows past `past`, or whole where none is named, and the cursor to read past next; its `right` part as a snapshot's. */
function cursorRead(
  left: readonly unknown[] | undefined,
  cursor: { readonly past?: string; readonly next: string },
): SealedRead<Part> {
  return {
    url: LIVE_POLL_URL,
    queries: {
      left: { ...sealed("left"), cursor, ...(left === undefined ? undefined : { rows: left }) },
      right: {
        ...sealed("right"),
        digest: "right",
        ...(left === undefined ? undefined : { rows: [] }),
      },
    },
  };
}

const IdRows = Schema.Array(Schema.Struct({ id: Schema.String }));

it.effect(
  "a read followed by cursor polls past the cursor its last answer named, joins an answer past it onto the rows held, and takes one past no cursor whole",
  () =>
    Effect.gen(function* () {
      const asked: (string | undefined)[] = [];

      const answers = [
        cursorRead([{ id: "b" }], { past: "1", next: "2" }),
        cursorRead([{ id: "c" }], { next: "3" }),
      ];

      const rows: unknown[] = [];

      const following = yield* Effect.forkChild(
        Stream.runForEach(
          decodedLiveRows<
            Part,
            { readonly left: typeof IdRows.Type; readonly right: typeof IdRows.Type }
          >(
            {
              poll: (_after, cursor) =>
                Effect.sync(() => {
                  asked.push(cursor);

                  return answers.shift() ?? cursorRead(undefined, { past: "3", next: "3" });
                }),
            },
            cursorRead([{ id: "a" }], { past: "0", next: "1" }),
            Schema.Struct({ left: IdRows, right: IdRows }),
            (held, past) => ({ ...past, left: [...held.left, ...past.left] }),
          ),
          (whole) => Effect.sync(() => void rows.push(whole)),
        ),
      );

      yield* settled;
      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;
      assert.deepEqual(rows, [
        { left: [{ id: "a" }], right: [] },
        { left: [{ id: "a" }, { id: "b" }], right: [] },
        { left: [{ id: "c" }], right: [] },
      ]);
      assert.deepEqual(asked.slice(0, 3), ["1", "2", "3"]);
      yield* Fiber.interrupt(following);
    }),
);

it.effect("a read whose session the service refuses as signed out ends, and is asked no more", () =>
  Effect.gen(function* () {
    const exit = yield* liveRows<Part>(
      { poll: () => Effect.succeed(LIVE_SIGNED_OUT) },
      polledRead([], "0"),
    ).pipe(Stream.runDrain, Effect.exit);

    assert.ok(Exit.isFailure(exit));
  }),
);

/** A read followed over a scripted held poll, and the wait it hands, as it stands. */
const followedWithWait = Effect.gen(function* () {
  const live = polledLive<Part>(["left", "right"]);
  let handed: TxWait | undefined;

  const following = yield* Effect.forkChild(
    followTakingRows<Part, unknown>(
      {
        poll: live.poll,
        onTxWait: (wait) => {
          handed = wait;
        },
      },
      live.first(),
      Schema.Unknown,
      () => Effect.void,
    ),
  );

  yield* settled;

  return { live, following, wait: () => handed };
});

/** Whether the fiber has ended, and ended well. */
const succeeded = <A, E>(fiber: Fiber.Fiber<A, E>) => {
  const exit = fiber.pollUnsafe();

  return exit !== undefined && Exit.isSuccess(exit);
};

it.effect(
  "a write waits for the first answer carrying its txid, once an answer carried any, and a write that changed no row waits for none",
  () =>
    Effect.gen(function* () {
      const { live, following, wait } = yield* followedWithWait;
      live.set({ left: [{ id: "a" }], right: [] });
      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;
      assert.equal(wait(), undefined, "no answer carried a txid, so no wait is handed");

      live.set({ left: [{ id: "b" }] }, ["41"]);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;
      const unchanged = yield* Effect.forkChild(confirmWrite(wait(), undefined));
      const committed = yield* Effect.forkChild(confirmWrite(wait(), "42"));
      yield* settled;
      assert.ok(succeeded(unchanged), "no txid, nothing to wait for");
      yield* TestClock.adjust(Duration.seconds(1));
      assert.equal(committed.pollUnsafe(), undefined, "still waiting");

      live.set({ left: [{ id: "c" }] }, ["42"]);
      yield* settled;
      assert.ok(succeeded(committed), "confirmed on the answer carrying it");

      yield* Fiber.interrupt(following);
      assert.equal(wait(), undefined, "the wait is taken back once the read is let go");
    }),
);

it.effect(
  "a write waits from the first answer on for one every part of which was read at a snapshot showing its transaction, and one an answer already showed confirms at once",
  () =>
    Effect.gen(function* () {
      // Snapshots as Postgres spells them, `xmin:xmax:xip,…`, and no txids, as an answer its clock woke carries.
      let standing = polledRead([], "1", undefined, { left: "990:990:", right: "990:990:" });
      let handed: TxWait | undefined;

      const following = yield* Effect.forkChild(
        followTakingRows<Part, unknown>(
          {
            poll: () => Effect.sync(() => standing),
            onTxWait: (wait) => {
              handed = wait;
            },
          },
          standing,
          Schema.Unknown,
          () => Effect.void,
        ),
      );

      yield* settled;
      assert.ok(handed !== undefined, "the first answer carried snapshots, so a wait is handed");

      const committed = yield* Effect.forkChild(confirmWrite(handed, "1001"));
      standing = polledRead([{ id: "a" }], "2", undefined, {
        left: "1002:1002:",
        right: "999:1002:1001",
      });
      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;
      assert.equal(committed.pollUnsafe(), undefined, "one part read it still running");

      standing = polledRead([{ id: "a" }], "2", undefined, {
        left: "1002:1002:",
        right: "1000:1003:1000",
      });
      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;
      assert.ok(succeeded(committed), "confirmed on the answer every part of which shows it");

      const earlier = yield* Effect.forkChild(confirmWrite(handed, "997"));
      yield* settled;
      assert.ok(succeeded(earlier), "an answer already showed it");
      yield* Fiber.interrupt(following);
    }),
);

it.effect(
  "a read back from minutes in the background asks past its sync id rather than whole, the foreground clock having stood still",
  () =>
    Effect.gen(function* () {
      const foreground = yield* testForegroundClock;
      const asked: (string | undefined)[] = [];
      const resumed = yield* Deferred.make<void>();

      const read = (next: string): SealedRead<Part> => ({
        url: LIVE_POLL_URL,
        queries: {
          left: { ...sealed("left"), rows: [], sync: { next } },
          right: { ...sealed("right"), rows: [], sync: { next } },
        },
      });

      const poll = (_after: string | undefined, _cursor?: string, sync?: string) =>
        Effect.gen(function* () {
          asked.push(sync);

          // Note that the first poll is the one the background cut off: it answers only once the app is back, nothing having moved.
          if (asked.length === 1) yield* Deferred.await(resumed);

          return read("10");
        });

      const following = yield* Effect.forkChild(
        followTakingRows<Part, unknown>({ poll }, read("10"), Schema.Unknown, () => Effect.void),
      ).pipe(Effect.provideService(ForegroundClock, foreground));

      yield* settled;
      foreground.away();
      yield* TestClock.adjust(Duration.minutes(7));
      foreground.back();
      yield* Deferred.succeed(resumed, undefined);
      yield* settled;
      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;

      assert.deepEqual(asked.slice(0, 2), ["10", "10"]);
      yield* Fiber.interrupt(following);
    }),
);
