import { expect, it } from "@effect/vitest";
import { LIVE_POLL_URL, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { followedDelta } from "./followed-delta.js";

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

const UNANSWERED = { failure: "unanswered" };

it.effect.each([
  ["its first read fails", [UNANSWERED, sealed("8")], true, ["7", "", "8"]],
  ["a later ask fails", [sealed("8", "7"), UNANSWERED, sealed("9")], true, ["7", "8", "", "9"]],
  ["its rows are not taken", [sealed("8", "7"), sealed("9")], false, ["7", "", ""]],
  ["it is signed out", [sealed("8", "7"), LIVE_SIGNED_OUT], true, ["7", "8"]],
] as const)(
  "a follow from a kept cursor asks whole after a failure and past the cursor otherwise, when %s",
  ([, answers, resumes, expected]) =>
    Effect.gen(function* () {
      const asks: string[] = [];
      let kept: string | undefined = "7";

      const following = yield* Effect.forkChild(
        followedDelta({
          cursor: {
            get: () => kept,
            set: (sync) => {
              kept = sync;
            },
            drop: () => {
              kept = undefined;
            },
          },
          ask: (sync) =>
            Effect.suspend(() => {
              const answer = answers[asks.length];
              asks.push(sync);

              return answer === undefined ? Effect.never : Effect.succeed(answer);
            }),
          rows: WORKSPACE_MEMBERS_READ.rows,
          take: () => Effect.succeed(resumes),
        }),
      );

      yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 3 });
      yield* Fiber.interrupt(following);

      expect(asks).toEqual(expected);
    }),
);
