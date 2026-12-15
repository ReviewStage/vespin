import { describe, expect, it } from "vitest";
import {
  PermanentError,
  POST_TURN_OUTCOME,
  POST_TURN_POLICY,
  type PostTurnStep,
  RetryableError,
  runPostTurnSteps,
} from "./index.js";
import { FakeClock } from "./testing/index.js";

const failing = (name: string, policy: PostTurnStep["policy"], errors: readonly unknown[]) => {
  const seen = { runs: 0 };

  const step: PostTurnStep = {
    name,
    policy,
    run: async () => {
      const error = errors[seen.runs];
      seen.runs += 1;

      if (error !== undefined) throw error;
    },
  };

  return { step, seen };
};

describe("runPostTurnSteps", () => {
  it("runs every step in order with the context", async () => {
    const seen: string[] = [];

    const step = (name: string): PostTurnStep => ({
      name,
      policy: POST_TURN_POLICY.SAFE,
      run: async ({ turnId }) => void seen.push(`${name}:${turnId}`),
    });

    const report = await runPostTurnSteps([step("a"), step("b")], { turnId: "t" });
    expect(seen).toEqual(["a:t", "b:t"]);
    expect(report.map((one) => one.outcome)).toEqual([
      POST_TURN_OUTCOME.DONE,
      POST_TURN_OUTCOME.DONE,
    ]);
  });

  it("gives up on a retryable step after its attempts, and goes on to the next", async () => {
    const clock = new FakeClock();

    const flaky = failing("flaky", POST_TURN_POLICY.ONCE, [
      new RetryableError("a"),
      new RetryableError("b"),
      new RetryableError("c"),
    ]);

    const after = failing("after", POST_TURN_POLICY.SAFE, []);

    const report = await runPostTurnSteps(
      [flaky.step, after.step],
      { turnId: "t" },
      { sleep: clock.sleep, maxAttempts: 3, backoffMs: 100 },
    );

    expect(report.map((one) => [one.outcome, one.attempts])).toEqual([
      [POST_TURN_OUTCOME.EXHAUSTED, 3],
      [POST_TURN_OUTCOME.DONE, 1],
    ]);
    expect(clock.sleeps).toEqual([100, 200]);
  });

  it("never retries a permanent failure, even on a safe step", async () => {
    const step = failing("safe", POST_TURN_POLICY.SAFE, [new PermanentError("gone")]);

    const [report] = await runPostTurnSteps(
      [step.step],
      { turnId: "t" },
      { sleep: new FakeClock().sleep },
    );

    expect(report?.outcome).toBe(POST_TURN_OUTCOME.FAILED);
    expect(step.seen.runs).toBe(1);
  });

  it("retries an unknown error on a safe step but not on a once step", async () => {
    const clock = new FakeClock();
    const safe = failing("safe", POST_TURN_POLICY.SAFE, [new Error("reset")]);
    const once = failing("once", POST_TURN_POLICY.ONCE, [new Error("reset")]);

    const report = await runPostTurnSteps(
      [safe.step, once.step],
      { turnId: "t" },
      { sleep: clock.sleep },
    );

    expect(report.map((one) => [one.outcome, one.attempts])).toEqual([
      [POST_TURN_OUTCOME.DONE, 2],
      [POST_TURN_OUTCOME.FAILED, 1],
    ]);
  });

  it("refuses fewer than one attempt", async () => {
    await expect(runPostTurnSteps([], { turnId: "t" }, { maxAttempts: 0 })).rejects.toThrow(
      RangeError,
    );
  });
});
