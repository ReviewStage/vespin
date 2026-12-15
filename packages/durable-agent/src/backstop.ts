import {
  type BackstopSweep,
  type BackstopSweeper,
  isSettled,
  startToken,
  type TurnRecord,
  type TurnStore,
  WORKFLOW_KIND,
  type WorkflowEngine,
  type WorkflowKind,
} from "./types.js";

export const BACKSTOP_CATCH = {
  UNSTARTED: "unstarted",
  LAPSED: "lapsed",
} as const;

export type BackstopCatchKind = (typeof BACKSTOP_CATCH)[keyof typeof BACKSTOP_CATCH];

export interface BackstopCatch {
  readonly kind: BackstopCatchKind;
  readonly turn: TurnRecord;
}

export interface BackstopSweeperOptions {
  readonly store: TurnStore;
  readonly engine: WorkflowEngine;
  readonly unstartedAfterMs: number;
  readonly lapsedAfterMs: number;
  readonly limit: number;
  readonly onCatch: (caught: BackstopCatch) => void;
  readonly onError: (turn: TurnRecord, error: Error) => void;
}

export const BACKSTOP_DEFAULTS = {
  unstartedAfterMs: 2 * 60_000,
  lapsedAfterMs: 15 * 60_000,
  limit: 100,
} as const;

const ignore = (): void => undefined;

const workflowKindOf = (turn: TurnRecord): WorkflowKind =>
  isSettled(turn.status) ? WORKFLOW_KIND.TURN_SETTLED : WORKFLOW_KIND.TURN_RUN;

const startWorkflow = (
  engine: WorkflowEngine,
  kind: WorkflowKind,
  turnId: string,
): Promise<boolean> =>
  kind === WORKFLOW_KIND.TURN_RUN
    ? engine.startTurnRun(turnId, startToken(kind, turnId))
    : engine.startTurnSettled(turnId, startToken(kind, turnId));

const startUnstarted = async (
  options: BackstopSweeperOptions,
  turn: TurnRecord,
  nowMs: number,
): Promise<boolean> => {
  const kind = workflowKindOf(turn);
  const started = await startWorkflow(options.engine, kind, turn.turnId);
  await options.store.markWorkflowStarted(turn.turnId, kind, nowMs);

  if (started) options.onCatch({ kind: BACKSTOP_CATCH.UNSTARTED, turn });

  return started;
};

const reapStuck = async (
  options: BackstopSweeperOptions,
  turn: TurnRecord,
  nowMs: number,
): Promise<boolean> => {
  const { reaped } = await options.store.reapLapsedTurn(turn.turnId, turn.attempt, nowMs);

  if (reaped) options.onCatch({ kind: BACKSTOP_CATCH.LAPSED, turn });

  return reaped;
};

const each = async (
  options: BackstopSweeperOptions,
  turns: readonly TurnRecord[],
  act: (turn: TurnRecord) => Promise<boolean>,
): Promise<{ readonly done: number; readonly failed: number }> => {
  let done = 0;
  let failed = 0;

  for (const turn of turns) {
    try {
      if (await act(turn)) done += 1;
    } catch (caught) {
      failed += 1;
      options.onError(turn, caught instanceof Error ? caught : new Error(String(caught)));
    }
  }

  return { done, failed };
};

export const createBackstopSweeper = (
  given: Pick<BackstopSweeperOptions, "store" | "engine"> & Partial<BackstopSweeperOptions>,
): BackstopSweeper => {
  const options: BackstopSweeperOptions = {
    ...BACKSTOP_DEFAULTS,
    onCatch: ignore,
    onError: ignore,
    ...given,
  };

  return {
    sweep: async (nowMs): Promise<BackstopSweep> => {
      const unstarted = await options.store.listUnstartedWorkflowTurns(
        nowMs - options.unstartedAfterMs,
        options.limit,
      );

      const starts = await each(options, unstarted, (turn) => startUnstarted(options, turn, nowMs));

      const stuck = await options.store.listStuckWorkflowTurns(
        nowMs - options.lapsedAfterMs,
        options.limit,
      );

      const reaps = await each(options, stuck, (turn) => reapStuck(options, turn, nowMs));

      return { started: starts.done, reaped: reaps.done, failed: starts.failed + reaps.failed };
    },
  };
};
