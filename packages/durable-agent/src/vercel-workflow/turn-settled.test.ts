import { describe, expect, it } from "vitest";
import { FatalError, RetryableError as WorkflowRetryableError } from "workflow";
import {
  PermanentError,
  POST_TURN_POLICY,
  type PostTurnStep,
  postTurnStepNames,
  RetryableError,
} from "../index.js";
import { createTurnSettledWorkflow, runTurnSettledStep } from "./turn-settled.js";

interface Turn {
  readonly turnId: string;
}

const TURN: Turn = { turnId: "turn-1" };

const throwing = (name: string, policy: PostTurnStep["policy"], error: Error) => {
  const step: PostTurnStep<Turn> = {
    name,
    policy,
    run: async () => {
      throw error;
    },
  };

  return step;
};

const caughtBy = async (run: Promise<void>): Promise<Error> => {
  try {
    await run;
  } catch (caught) {
    if (caught instanceof Error) return caught;
  }

  throw new Error("the step did not fail");
};

describe("runTurnSettledStep", () => {
  it("fails a permanent refusal fatally, so the workflow never retries it", async () => {
    const steps = [throwing("slack-post", POST_TURN_POLICY.SAFE, new PermanentError("404"))];

    const caught = await caughtBy(runTurnSettledStep(steps, "slack-post", TURN));

    expect(FatalError.is(caught)).toBe(true);
    expect(caught).toHaveProperty("message", "404");
  });

  it("retries a transient failure after the wait the step asked for", async () => {
    const steps = [
      throwing(
        "github-post",
        POST_TURN_POLICY.ONCE,
        new RetryableError("503", { retryAfterMs: 5_000 }),
      ),
    ];

    const before = Date.now();
    const caught = await caughtBy(runTurnSettledStep(steps, "github-post", TURN));

    expect(WorkflowRetryableError.is(caught)).toBe(true);
    expect(FatalError.is(caught)).toBe(false);

    if (!(caught instanceof WorkflowRetryableError)) throw new Error("not a workflow retry");
    const retryAt = caught.retryAfter.getTime();

    expect(retryAt - before).toBeGreaterThanOrEqual(5_000);
    expect(retryAt - before).toBeLessThan(60_000);
  });

  it("retries an unclassified failure of a safe step and never retries one of a once step", async () => {
    const safe = await caughtBy(
      runTurnSettledStep(
        [throwing("live-activity", POST_TURN_POLICY.SAFE, new Error("boom"))],
        "live-activity",
        TURN,
      ),
    );

    const once = await caughtBy(
      runTurnSettledStep(
        [throwing("push", POST_TURN_POLICY.ONCE, new Error("boom"))],
        "push",
        TURN,
      ),
    );

    expect(FatalError.is(safe)).toBe(false);
    expect(WorkflowRetryableError.is(safe)).toBe(false);
    expect(FatalError.is(once)).toBe(true);
  });

  it("fails fatally on a step name the deployment no longer has", async () => {
    const caught = await caughtBy(runTurnSettledStep([], "retired", TURN));

    expect(FatalError.is(caught)).toBe(true);
  });

  it("runs the named step with the turn", async () => {
    const seen: Turn[] = [];

    const steps: PostTurnStep<Turn>[] = [
      {
        name: "count",
        policy: POST_TURN_POLICY.ONCE,
        run: async (turn) => {
          seen.push(turn);
        },
      },
    ];

    await runTurnSettledStep(steps, "count", TURN);

    expect(seen).toEqual([TURN]);
  });
});

describe("createTurnSettledWorkflow", () => {
  it("runs every named step in order and carries on past one that failed", async () => {
    const ran: string[] = [];

    const workflow = createTurnSettledWorkflow<Turn>({
      runStep: async (turn, name) => {
        ran.push(`${turn.turnId}:${name}`);

        if (name === "slack-post") throw new FatalError("refused");
      },
    });

    const report = await workflow(TURN, ["count", "slack-post", "push"]);

    expect(ran).toEqual(["turn-1:count", "turn-1:slack-post", "turn-1:push"]);
    expect(report).toEqual({ ran: ["count", "push"], failed: ["slack-post"] });
  });
});

describe("postTurnStepNames", () => {
  const steps: PostTurnStep<Turn>[] = [
    { name: "count", policy: POST_TURN_POLICY.ONCE, run: async () => {} },
    {
      name: "queue-after-settle",
      policy: POST_TURN_POLICY.SAFE,
      inlineFastPath: true,
      run: async () => {},
    },
  ];

  it("leaves out the inline fast path once it ran after commit", () => {
    expect(postTurnStepNames(steps, true)).toEqual(["count"]);
  });

  it("keeps the inline fast path when a recovered start never ran it", () => {
    expect(postTurnStepNames(steps, false)).toEqual(["count", "queue-after-settle"]);
  });
});
