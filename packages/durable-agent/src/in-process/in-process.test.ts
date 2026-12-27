import { describe, expect, it } from "vitest";
import { hookToken, WORKFLOW_KIND } from "../index.js";
import { createInProcessEngine, type InProcessRun } from "./index.js";

describe("createInProcessEngine", () => {
  it("starts each token once and routes it to its workflow", async () => {
    const seen: string[] = [];

    const engine = createInProcessEngine({
      runTurn: async (run) => void seen.push(`${run.kind}:${run.turnId}`),
      runTurnSettled: async (run) => void seen.push(`${run.kind}:${run.turnId}`),
    });

    expect(await engine.startTurnRun("t", "turn-run:t")).toBe(true);
    expect(await engine.startTurnRun("t", "turn-run:t")).toBe(false);
    expect(await engine.startTurnSettled("t", "turn-settled:t")).toBe(true);
    await engine.idle();
    expect(seen).toEqual([`${WORKFLOW_KIND.TURN_RUN}:t`, `${WORKFLOW_KIND.TURN_SETTLED}:t`]);
    expect(await engine.startTurnRun("t", "turn-run:t")).toBe(false);
  });

  it("frees a failed run's token so it can start again, and reports the failure", async () => {
    const failures: string[] = [];
    let tries = 0;

    const engine = createInProcessEngine({
      runTurn: async () => {
        tries += 1;

        if (tries === 1) throw new Error("boom");
      },
      runTurnSettled: async () => {},
      onError: (run, error) => void failures.push(`${run.token}:${String(error)}`),
    });

    await engine.startTurnRun("t", "turn-run:t");
    await engine.idle();
    expect(failures).toEqual(["turn-run:t:Error: boom"]);
    expect(await engine.startTurnRun("t", "turn-run:t")).toBe(true);
    await engine.idle();
    expect(tries).toBe(2);
  });

  it("wakes a run waiting on the settled hook", async () => {
    const steps: string[] = [];

    const engine = createInProcessEngine({
      runTurn: async () => {},
      runTurnSettled: async (run: InProcessRun) => {
        steps.push("waiting");
        await run.waitForHook(hookToken.turnSettled(run.turnId));
        steps.push("settled");
      },
    });

    await engine.startTurnSettled("t", "turn-settled:t");
    await Promise.resolve();
    expect(engine.running()).toEqual(["turn-settled:t"]);
    await engine.resumeTurnSettled("t");
    await engine.idle();
    expect(steps).toEqual(["waiting", "settled"]);
    expect(engine.running()).toEqual([]);
  });

  it("keeps a resume that arrives before the run waits", async () => {
    const engine = createInProcessEngine({
      runTurn: async (run) => run.waitForHook(hookToken.hostBack("mac-1")),
      runTurnSettled: async () => {},
    });

    await engine.resumeHostBack("mac-1");
    await engine.startTurnRun("t", "turn-run:t");
    await engine.idle();
    expect(engine.running()).toEqual([]);
  });
});
