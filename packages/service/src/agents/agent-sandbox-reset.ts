import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { runningTurnIds, settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { forgetAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import {
  forgetSessionSandbox,
  sessionSandboxOf,
} from "@repo/database/models/agent-session-sandboxes";
import { type Agent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { evictSessionClaim, withSessionClaim } from "@repo/database/models/session-claims";
import type { StoreWriter } from "@repo/database/models/writer";
import type { AgentSummary } from "@repo/features/agent-wire";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { DateTime, Duration, Effect, Option, Predicate } from "effect";
import { TURN_FAILURE } from "../core.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { reachedAgentById } from "./agent-reach.js";
import { agentLogIds } from "./coder-host/agent-log.js";
import { holdingRunner } from "./coder-host/runner-lease.js";
import { summaryOf } from "./coder-host/stop.js";
import { ownDriveReleased } from "./drive-era.js";
import { runsInCloudSandbox } from "./machine/in-sandbox.js";
import { sessionPlacedSandbox } from "./sandbox-placement.js";
import { recordedSandboxDiscarded } from "./sandbox-use.js";

const SANDBOX_RESET = {
  LEASE_WAIT: Duration.seconds(45),
  CLAIM_WAIT: Duration.seconds(15),
  DELETE_WAIT: Duration.seconds(10),
} as const;

const deletedIfReached = (sessionId: string, instanceId: string) =>
  Effect.gen(function* () {
    const api = yield* sessionPlacedSandbox(sessionId);
    yield* api.delete(instanceId);
    yield* ownDriveReleased(api, instanceId);
  }).pipe(
    Effect.timeout(SANDBOX_RESET.DELETE_WAIT),
    Effect.catch((failure) =>
      Effect.logWarning(
        `a reset sandbox was not deleted and is left to the release sweep: ${failureKind(failure)}`,
      ),
    ),
  );

const sandboxForgotten = (agent: Agent, sessionId: string) =>
  withSessionClaim(
    sessionId,
    Effect.gen(function* () {
      yield* recordAgentRunnerToken(agent.userId, agent.id, null);
      const recorded = yield* sessionSandboxOf(sessionId);

      if (Option.isNone(recorded)) return;
      const { instanceId } = recorded.value;
      yield* deletedIfReached(sessionId, instanceId);
      yield* recordedSandboxDiscarded(instanceId);
      yield* forgetAgentRunnerRecord(agent.userId, sessionId, instanceId);
      yield* forgetSessionSandbox(sessionId, instanceId);
    }),
    SANDBOX_RESET.CLAIM_WAIT,
  );

const openTurnsCanceled = (writer: StoreWriter, agent: Agent) =>
  Effect.gen(function* () {
    const { userId, conversationId } = agent;
    const open = yield* runningTurnIds(conversationId);

    if (open.length === 0) return;
    const at = yield* DateTime.nowAsDate;

    yield* Effect.forEach(
      open,
      (turnId) => writer.requestTurnCancel({ userId, conversationId }, { turnId, at }),
      { discard: true },
    );
    yield* settleRunnerLostTurns(
      writer,
      conversationId,
      at.getTime(),
      TURN_FAILURE.RUNNER_LOST,
      undefined,
      new Set(open),
    );
  });

export const resetAgentSandboxById = /* @__PURE__ */ Effect.fn("web/resetAgentSandbox")(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<AgentSummary, HostedRefusal, DatabaseServices | SandboxRegistry> {
  const { agent, target } = yield* reachedAgentById(db, id);

  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (!runsInCloudSandbox(agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

  if (sessionId === undefined) return yield* summaryOf(db, agent);

  yield* Effect.gen(function* () {
    yield* evictSessionClaim(sessionId);

    yield* holdingRunner(
      agent.id,
      Effect.gen(function* () {
        const standing = (yield* recordedRuntimeSession(target)) ?? sessionId;
        yield* sandboxForgotten(agent, standing);
        yield* openTurnsCanceled(yield* writer, agent);
      }),
      SANDBOX_RESET.LEASE_WAIT,
    );
  }).pipe(
    Effect.tapError((failure) =>
      Effect.logWarning(`an agent's sandbox was not reset: ${failureKind(failure)}`),
    ),
    Effect.mapError((failure) =>
      Predicate.isTagged(failure, "RunnerLeaseBusy") ||
      Predicate.isTagged(failure, "SessionClaimBusy") ||
      Predicate.isTagged(failure, "SessionClaimLost")
        ? HOSTED_REFUSAL.AGENT_NOT_READY
        : HOSTED_REFUSAL.UNAVAILABLE,
    ),
    Effect.annotateLogs(agentLogIds(agent, sessionId)),
  );

  return yield* summaryOf(db, agent);
});
