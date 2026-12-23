import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  type AgentLatestTurn,
  latestTurnsOf,
  readAgent,
} from "@repo/database/models/agent-store";
import {
  type FailedRunToRetry,
  failedAutomationRun,
  failStartedRun,
  pauseFailingAutomation,
  startedRunNeverCompleted,
} from "@repo/database/models/automation-store";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { AGENT_FAILURE, type AgentFailure } from "@repo/features/agent-wire";
import { AUTOMATION_RUN_REASON, type AutomationRunReason } from "@repo/features/automation-wire";
import { causeKind } from "@repo/runtime/effect";
import { TURN_STATUS } from "@repo/wire";
import { Clock, Duration, Effect, Option } from "effect";
import { CODER_REFUSAL } from "../agents/coder-host/bounds.js";
import { CARRY_ON_OUTCOME, decidedCarryOn } from "../agents/coder-host/carry-on.js";
import { agentFailureOf } from "../agents/coder-host/status.js";
import { TURN_FAILURE } from "../core.js";
import { AutomationCadence } from "./automation-cadence.js";

const RUN_FAILURES = {
  RETRY_DELAY: Duration.minutes(5),
  PAUSE_STREAK: 3,
} as const;

const UNRETRIED: ReadonlySet<AutomationRunReason> = new Set([
  AUTOMATION_RUN_REASON.CREATOR_LEFT,
  AUTOMATION_RUN_REASON.CREDENTIAL_MISSING,
  AUTOMATION_RUN_REASON.MANAGER_UNREACHABLE,
]);

const MODEL_FAILURES: ReadonlySet<string> = new Set([
  TURN_FAILURE.MODEL,
  TURN_FAILURE.PLAN_LIMIT,
  TURN_FAILURE.REFUSAL,
]);

const CREDENTIAL_FAILURES: ReadonlySet<AgentFailure | undefined> = new Set([
  AGENT_FAILURE.CREDENTIAL_MISSING,
  AGENT_FAILURE.PLAN_MISSING,
  AGENT_FAILURE.PLAN_SIGNED_OUT,
  AGENT_FAILURE.PLAN_UNREADABLE,
]);

function reasonOfTurnFailure(turn: AgentLatestTurn): AutomationRunReason {
  const keyUnreadable = turn.failureDetail?.includes(CODER_REFUSAL.ACCOUNT_KEY_UNREADABLE) === true;

  if (keyUnreadable || CREDENTIAL_FAILURES.has(agentFailureOf(turn))) {
    return AUTOMATION_RUN_REASON.CREDENTIAL_MISSING;
  }

  return turn.failure !== null && MODEL_FAILURES.has(turn.failure)
    ? AUTOMATION_RUN_REASON.MODEL
    : AUTOMATION_RUN_REASON.UNAVAILABLE;
}

const retried = Effect.fnUntraced(function* (run: FailedRunToRetry) {
  if (run.retryOf !== null || (run.reason !== null && UNRETRIED.has(run.reason))) return false;
  const cadence = yield* AutomationCadence;

  return yield* cadence
    .publish(
      {
        automationId: run.automationId,
        dedupeKey: JSON.stringify(["retry", run.id]),
        firing: run.firing,
        firedAt: yield* Clock.currentTimeMillis,
        retryOf: run.id,
        ...(run.payload === null ? undefined : { payload: run.payload }),
      },
      RUN_FAILURES.RETRY_DELAY,
    )
    .pipe(
      Effect.as(true),
      Effect.catchTag("AutomationCadenceUnavailable", (failure) =>
        Effect.as(
          Effect.logWarning(
            `a failed automation run was not retried: ${failure.code ?? "unreachable"}`,
          ),
          false,
        ),
      ),
    );
});

const pausedIfFailing = Effect.fnUntraced(function* (automationId: string) {
  const paused = yield* pauseFailingAutomation(automationId, RUN_FAILURES.PAUSE_STREAK);

  if (Option.isNone(paused)) return;
  const cadence = yield* AutomationCadence;
  yield* cadence
    .keep(paused.value)
    .pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `a paused automation's schedule stands: ${failure.code ?? "unreachable"}`,
        ),
      ),
    );
});

const failureHandled = Effect.fnUntraced(function* (runId: string) {
  const run = yield* failedAutomationRun(runId);

  if (Option.isNone(run)) return;

  if (yield* retried(run.value)) return;
  yield* pausedIfFailing(run.value.automationId);
});

const logged = (work: Effect.Effect<void, unknown, DatabaseServices>) =>
  work.pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("a failed automation run was neither retried nor counted", {
        failure: causeKind(cause),
      }),
    ),
  );

export function automationRunFailed(runId: string): Effect.Effect<void, never, DatabaseServices> {
  return logged(failureHandled(runId));
}

const agentFailureRecorded = Effect.fnUntraced(function* (
  agent: Agent,
  settledTurnId: string | undefined,
) {
  const run = yield* startedRunNeverCompleted(agent.id);

  if (Option.isNone(run)) return;
  const latestTurns = yield* latestTurnsOf(agent.userId, [agent.conversationId]);
  const latest = latestTurns.get(agent.conversationId);

  if (latest === undefined || latest.status !== TURN_STATUS.FAILED) return;

  if (settledTurnId !== undefined && latest.id !== settledTurnId) return;

  if (latest.queuedAt.getTime() < run.value.firedAt.getTime()) return;
  const carryOn = yield* decidedCarryOn(agent, latest);

  if (carryOn.outcome !== CARRY_ON_OUTCOME.NONE) return;
  const reason = reasonOfTurnFailure(latest);

  if (!(yield* failStartedRun(run.value.id, agent.id, reason))) return;
  yield* failureHandled(run.value.id);
});

export function recordRunOutcomeAfterTurn(
  turn: SettledAgentTurn,
  agent: Option.Option<Agent>,
): Effect.Effect<void, never, DatabaseServices> {
  return turn.status === TURN_STATUS.FAILED && Option.isSome(agent)
    ? logged(agentFailureRecorded(agent.value, turn.turnId))
    : Effect.void;
}

export function reconcileRunOutcome(
  userId: string,
  agentId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return logged(
    Effect.flatMap(readAgent(userId, agentId), (agent) =>
      Option.isSome(agent) ? agentFailureRecorded(agent.value, undefined) : Effect.void,
    ),
  );
}
