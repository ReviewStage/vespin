import { readAgentOfConversation } from "@repo/database/models/agent-store";
import { armDueCheck, DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { settledTurnOf } from "@repo/database/models/turn-state";
import { type SettledAgentTurn, SettledTurnOutbox } from "@repo/database/models/writer";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { Clock, Effect, Layer, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
} from "../../due-checks/due-check-handler.js";
import {
  DURABLE_TURNS_PLACE,
  DURABLE_TURNS_WORK,
  DurableTurnsGate,
  durableTurnsOn,
} from "./rollout-gate.js";
import { turnSettledStarted } from "./turn-settled-starts.js";
import { VESPIN_POST_TURN_STEP } from "./vespin-post-turn-steps.js";

export const WORKFLOW_START = {
  RECOVERS_AFTER_MS: 30_000,
} as const;

const EVERY_STEP = Object.values(VESPIN_POST_TURN_STEP);

const afterTurnRolledOut = Effect.map(DurableTurnsGate, (gate) =>
  Object.values(gate[DURABLE_TURNS_WORK.AFTER_TURN]).some(
    (rollout) => rollout.workspaces.size > 0 || rollout.agentPercent > 0,
  ),
);

export const workflowStartArmed = (turn: SettledAgentTurn) =>
  Effect.gen(function* () {
    if (!(yield* afterTurnRolledOut)) return false;
    const agent = yield* readAgentOfConversation(turn.userId, turn.conversationId);

    if (Option.isNone(agent)) return false;

    const durable = durableTurnsOn(yield* DurableTurnsGate, {
      work: DURABLE_TURNS_WORK.AFTER_TURN,
      place:
        agent.value.machine === AGENT_MACHINE.DEVICE
          ? DURABLE_TURNS_PLACE.MAC
          : DURABLE_TURNS_PLACE.CLOUD,
      workspaceId: agent.value.organizationId,
      agentId: agent.value.id,
    });

    if (!durable) return false;
    const now = yield* Clock.currentTimeMillis;

    yield* armDueCheck({
      kind: DUE_CHECK_KIND.WORKFLOW_START,
      id: turn.turnId,
      dueAt: now + WORKFLOW_START.RECOVERS_AFTER_MS,
    });

    return true;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning("a settled turn's after-turn workflow was not armed", failure),
        false,
      ),
    ),
  );

export const settledTurnOutbox = Layer.succeed(SettledTurnOutbox, { armed: workflowStartArmed });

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
