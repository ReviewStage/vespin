import { GOAL_EVENT, type GoalEvent } from "@repo/wire/ui-messages";
import { Schema } from "effect";
import type { ThreadGoal, ThreadGoalStatus } from "./codex-protocol/v2/index.js";
import { RUNNER_EVENT, type RunnerGoal } from "./protocol.js";

const CODEX_GOAL_STATUS = {
  ACTIVE: "active",
  PAUSED: "paused",
  BLOCKED: "blocked",
  USAGE_LIMITED: "usageLimited",
  BUDGET_LIMITED: "budgetLimited",
  COMPLETE: "complete",
} as const satisfies Record<string, ThreadGoalStatus>;

export const GOAL_OBJECTIVE_MAX = 4000;

export type GoalSeen = Pick<
  ThreadGoal,
  "objective" | "status" | "tokensUsed" | "tokenBudget" | "updatedAt"
>;

const GoalSeenSchema = Schema.Struct({
  objective: Schema.String,
  status: Schema.Literals(Object.values(CODEX_GOAL_STATUS)),
  tokensUsed: Schema.Number,
  tokenBudget: Schema.NullOr(Schema.Number),
  updatedAt: Schema.Number,
});

export const decodeGoalAnswer = Schema.decodeUnknownOption(
  Schema.Struct({ goal: Schema.NullOr(GoalSeenSchema) }),
);

export function goalRuns(goal: GoalSeen | undefined): boolean {
  return goal?.status === CODEX_GOAL_STATUS.ACTIVE;
}

const SETTLED: ReadonlySet<ThreadGoalStatus> = new Set([
  CODEX_GOAL_STATUS.COMPLETE,
  CODEX_GOAL_STATUS.BLOCKED,
  CODEX_GOAL_STATUS.BUDGET_LIMITED,
]);

function statusMove(
  before: ThreadGoalStatus | undefined,
  status: ThreadGoalStatus,
): GoalEvent | undefined {
  switch (status) {
    case CODEX_GOAL_STATUS.ACTIVE:
      return before === undefined || SETTLED.has(before) ? GOAL_EVENT.SET : GOAL_EVENT.RESUMED;
    case CODEX_GOAL_STATUS.PAUSED:
    case CODEX_GOAL_STATUS.USAGE_LIMITED:
      return GOAL_EVENT.PAUSED;
    case CODEX_GOAL_STATUS.BLOCKED:
      return GOAL_EVENT.IMPOSSIBLE;
    case CODEX_GOAL_STATUS.BUDGET_LIMITED:
      return GOAL_EVENT.BUDGET_LIMITED;
    case CODEX_GOAL_STATUS.COMPLETE:
      return GOAL_EVENT.MET;
  }
}

function moveOf(event: GoalEvent, goal: GoalSeen): RunnerGoal {
  return {
    type: RUNNER_EVENT.GOAL,
    event,
    condition: goal.objective,
    reason: null,
    turns: null,
    tokens: goal.tokensUsed,
    tokenBudget: goal.tokenBudget,
  };
}

export function goalMoves(before: GoalSeen | undefined, after: GoalSeen): readonly RunnerGoal[] {
  const known = before !== undefined && before.objective === after.objective ? before : undefined;

  if (known !== undefined && known.status === after.status) return [];
  const set = known === undefined ? [moveOf(GOAL_EVENT.SET, after)] : [];
  const event = statusMove(known?.status, after.status);

  if (event === undefined) return set;

  return event === GOAL_EVENT.SET
    ? [moveOf(GOAL_EVENT.SET, after)]
    : [...set, moveOf(event, after)];
}

export function sameGoal(said: GoalSeen | undefined, read: GoalSeen | undefined): boolean {
  if (said === undefined || read === undefined) return said === read;

  return (
    said.objective === read.objective &&
    said.status === read.status &&
    said.updatedAt === read.updatedAt
  );
}

export function newerGoal(said: GoalSeen | undefined, awaited: GoalSeen | undefined): boolean {
  return (
    said !== undefined &&
    awaited !== undefined &&
    said.objective === awaited.objective &&
    said.updatedAt > awaited.updatedAt
  );
}

export function goalClearedUnnamed(): RunnerGoal {
  return {
    type: RUNNER_EVENT.GOAL,
    event: GOAL_EVENT.CLEARED,
    condition: "",
    reason: null,
    turns: null,
    tokens: null,
    tokenBudget: null,
  };
}

export function goalCleared(before: GoalSeen | undefined): RunnerGoal | undefined {
  return before === undefined ? undefined : moveOf(GOAL_EVENT.CLEARED, before);
}
