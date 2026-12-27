import { armDueCheck, DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { settledTurnOf } from "@repo/database/models/turn-state";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { Clock, Effect, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
} from "../../due-checks/due-check-handler.js";
import { turnSettledStarted } from "./turn-settled-starts.js";
import { VESPIN_POST_TURN_STEP } from "./vespin-post-turn-steps.js";

export const WORKFLOW_START = {
  RECOVERS_AFTER_MS: 30_000,
} as const;

const EVERY_STEP = Object.values(VESPIN_POST_TURN_STEP);

export const workflowStartArmed = (turn: SettledAgentTurn) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    armDueCheck({
      kind: DUE_CHECK_KIND.WORKFLOW_START,
      id: turn.turnId,
      dueAt: now + WORKFLOW_START.RECOVERS_AFTER_MS,
    }),
  );

const recovered = (turnId: string) =>
  Effect.gen(function* () {
    const turn = yield* settledTurnOf(turnId);

    if (Option.isNone(turn)) return DUE_CHECK_SETTLED;
    const started = yield* turnSettledStarted(turn.value, EVERY_STEP);

    if (!started) return DUE_CHECK_SETTLED;
    yield* Effect.logWarning("a settled turn's after-turn workflow was started late");

    return DUE_CHECK_ACTED;
  }).pipe(Effect.annotateLogs({ turnId }));

export const WORKFLOW_START_DUE_CHECK: DueCheckHandler = {
  handle: (turnId) => recovered(turnId),
  overdue: () => Effect.succeed([]),
};
