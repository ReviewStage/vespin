import { describe, expect, it } from "vitest";
import { createInProcessEngine } from "./in-process/index.js";
import {
  BACKSTOP_CATCH,
  type BackstopCatch,
  createBackstopSweeper,
  TURN_STATUS,
  type WorkflowEngine,
} from "./index.js";
import { MemoryTurnStore, turnRecord } from "./testing/index.js";

const MINUTE_MS = 60_000;

const recordingEngine = () => {
  const starts: string[] = [];
  const engine = createInProcessEngine({ runTurn: async () => {}, runTurnSettled: async () => {} });

  const recorded: WorkflowEngine = {
    ...engine,
    startTurnRun: (turnId, token) => {
      starts.push(token);

      return engine.startTurnRun(turnId, token);
    },
    startTurnSettled: (turnId, token) => {
      starts.push(token);

      return engine.startTurnSettled(turnId, token);
    },
  };

  return { starts, engine: recorded };
};

describe("createBackstopSweeper", () => {
  it("starts an unstarted turn's run, or its settled workflow once it has settled", async () => {
    const store = new MemoryTurnStore();
    const { starts, engine } = recordingEngine();
    const caught: BackstopCatch[] = [];
    store.put(turnRecord({ turnId: "queued" }), 0);
    store.put(turnRecord({ turnId: "done", status: TURN_STATUS.COMPLETED }), 0);
    store.put(turnRecord({ turnId: "young" }), 2 * MINUTE_MS);
    store.put(turnRecord({ turnId: "legacy", supervisor: null }), 0);

    const sweeper = createBackstopSweeper({
      store,
      engine,
      onCatch: (one) => void caught.push(one),
    });

    expect(await sweeper.sweep(3 * MINUTE_MS)).toEqual({ started: 2, reaped: 0, failed: 0 });
    expect(starts).toEqual(["turn-run:queued", "turn-settled:done"]);
    expect(caught.map((one) => one.kind)).toEqual([
      BACKSTOP_CATCH.UNSTARTED,
      BACKSTOP_CATCH.UNSTARTED,
    ]);
    expect(store.get("young").workflowStartedAtMs).toBeNull();
    expect(store.get("legacy").workflowStartedAtMs).toBeNull();
  });

  it("stamps a turn whose workflow already runs without counting it as caught", async () => {
    const store = new MemoryTurnStore();
    const { engine } = recordingEngine();
    await engine.startTurnRun("raced", "turn-run:raced");
    store.put(turnRecord({ turnId: "raced" }), 0);
    const sweeper = createBackstopSweeper({ store, engine });
    expect(await sweeper.sweep(5 * MINUTE_MS)).toEqual({ started: 0, reaped: 0, failed: 0 });
    expect(store.get("raced").workflowStartedAtMs).toBe(5 * MINUTE_MS);
  });

  it("reaps a turn fifteen minutes past its lease, fenced by its attempt", async () => {
    const store = new MemoryTurnStore();
    const { engine } = recordingEngine();

    const running = {
      status: TURN_STATUS.RUNNING,
      startedAtMs: 0,
      workflowStartedAtMs: 0,
      leaseUntilMs: MINUTE_MS,
    } as const;

    store.put(turnRecord({ ...running, turnId: "stuck", attempt: 3 }));
    store.put(turnRecord({ ...running, turnId: "recent", leaseUntilMs: 10 * MINUTE_MS }));
    const sweeper = createBackstopSweeper({ store, engine });
    expect(await sweeper.sweep(16 * MINUTE_MS)).toEqual({ started: 0, reaped: 1, failed: 0 });
    expect(store.get("stuck").status).toBe(TURN_STATUS.FAILED);
    expect(store.get("recent").status).toBe(TURN_STATUS.RUNNING);
  });

  it("goes on past a turn that throws and reports it", async () => {
    const store = new MemoryTurnStore();
    const { engine } = recordingEngine();
    store.put(turnRecord({ turnId: "bad" }), 0);
    store.put(turnRecord({ turnId: "good" }), 0);
    const errors: string[] = [];

    const failing: WorkflowEngine = {
      ...engine,
      startTurnRun: async (turnId, token) => {
        if (turnId === "bad") throw new Error("engine down");

        return engine.startTurnRun(turnId, token);
      },
    };

    const sweeper = createBackstopSweeper({
      store,
      engine: failing,
      onError: (turn) => void errors.push(turn.turnId),
    });

    expect(await sweeper.sweep(3 * MINUTE_MS)).toEqual({ started: 1, reaped: 0, failed: 1 });
    expect(errors).toEqual(["bad"]);
  });

  it("sweeps at most its limit of turns per kind", async () => {
    const store = new MemoryTurnStore();
    const { engine } = recordingEngine();

    for (const turnId of ["a", "b", "c"]) store.put(turnRecord({ turnId }), 0);
    const sweeper = createBackstopSweeper({ store, engine, limit: 2 });
    expect(await sweeper.sweep(3 * MINUTE_MS)).toEqual({ started: 2, reaped: 0, failed: 0 });
    expect(await sweeper.sweep(3 * MINUTE_MS)).toEqual({ started: 1, reaped: 0, failed: 0 });
  });
});
