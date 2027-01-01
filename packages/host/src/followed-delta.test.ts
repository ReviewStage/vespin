import { expect, it } from "@effect/vitest";
import { LIVE_POLL_URL, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { SyncTelemetry } from "@repo/sync";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { CatchupFallbacks } from "./catchup-fallbacks.js";
import { followedDelta } from "./followed-delta.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";

function sealed(next: string, past?: string) {
  const part = {
    capability: LIVE_POLL_URL,
    queryFingerprint: "fingerprint",
    expiresAt: 0,
    rows: [],
    sync: past === undefined ? { next } : { past, next },
  };

  return { url: LIVE_POLL_URL, queries: { members: part, former: part } };
}

function keptCursor() {
  let kept: string | undefined = "7";

  return {
    get: () => kept,
    set: (sync: string) => {
      kept = sync;
    },
    drop: () => {
      kept = undefined;
    },
  };
}

const UNANSWERED = { failure: "unanswered" };

it.effect.each([
  [
    "its first read fails",
    [UNANSWERED, sealed("8")],
    true,
    ["7", "", "8"],
    ["unanswered"],
    ["unanswered"],
  ],
  [
    "a later ask fails",
    [sealed("8", "7"), UNANSWERED, sealed("9")],
    true,
    ["7", "8", "", "9"],
    ["unanswered"],
    ["unanswered"],
  ],
  [
    "its rows are not taken",
    [sealed("8", "7"), sealed("9")],
    false,
    ["7", "", ""],
    ["rows_refused"],
    ["rows_refused"],
  ],
  ["it is signed out", [sealed("8", "7"), LIVE_SIGNED_OUT], true, ["7", "8"], ["signed_out"], []],
] as const)(
  "a follow from a kept cursor asks whole after a failure and past the cursor otherwise, when %s",
  ([, answers, resumes, expected, dropped, fellBack]) =>
    Effect.gen(function* () {
      const telemetry = recordingTelemetry();
      const fallbacks: string[] = [];
      const asks: string[] = [];

      const following = yield* Effect.forkChild(
        followedDelta({
          drawnIn: () => undefined,
          cursor: keptCursor(),
          ask: (sync) =>
            Effect.suspend(() => {
              const answer = answers[asks.length];
              asks.push(sync);

              return answer === undefined ? Effect.never : Effect.succeed(answer);
            }),
          rows: WORKSPACE_MEMBERS_READ.rows,
          take: () => Effect.succeed(resumes),
        }).pipe(
          Effect.provideService(SyncTelemetry, telemetry.sink),
          Effect.provideService(CatchupFallbacks, (reason) => void fallbacks.push(reason)),
        ),
      );

      yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 3 });
      yield* Fiber.interrupt(following);

      expect(asks).toEqual(expected);
      expect(telemetry.of("sync.read.cursor_drops")).toEqual(
        dropped.map((reason) => ({ value: 1, read: "workspaceMembers", reason })),
      );
      expect(fallbacks).toEqual(fellBack);
    }),
);

it.effect("a follow whose list is replaced asks whole again and draws into the new one", () =>
  Effect.gen(function* () {
    const asks: string[] = [];
    const taken: string[] = [];
    const telemetry = recordingTelemetry();
    let list = "old";

    const following = yield* Effect.forkChild(
      followedDelta({
        drawnIn: () => list,
        cursor: keptCursor(),
        ask: (sync) =>
          Effect.suspend(() => {
            asks.push(sync);

            if (asks.length === 2) list = "new";

            return asks.length > 3 ? Effect.never : Effect.succeed(sealed(String(7 + asks.length)));
          }),
        rows: WORKSPACE_MEMBERS_READ.rows,
        take: (_rows, _standing, into) => Effect.sync(() => taken.push(into) > 0),
      }).pipe(Effect.provideService(SyncTelemetry, telemetry.sink)),
    );

    yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 3 });
    yield* Fiber.interrupt(following);

    expect(asks).toEqual(["7", "8", "", "10"]);
    expect(taken).toEqual(["old", "new"]);
    expect(telemetry.of("sync.read.cursor_drops")).toEqual([
      { value: 1, read: "workspaceMembers", reason: "list_replaced" },
    ]);
  }),
);

it.effect("a cursor its take read afresh is not set back to the answer's", () =>
  Effect.gen(function* () {
    const cursor = keptCursor();

    const following = yield* Effect.forkChild(
      followedDelta({
        drawnIn: () => undefined,
        cursor,
        ask: (sync) => (sync === "7" ? Effect.succeed(sealed("8", "7")) : Effect.never),
        rows: WORKSPACE_MEMBERS_READ.rows,
        take: () =>
          Effect.sync(() => {
            cursor.set("9");

            return true;
          }),
      }),
    );

    yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 3 });
    yield* Fiber.interrupt(following);

    expect(cursor.get()).toEqual("9");
  }),
);
