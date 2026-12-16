import { INPUT_LINE } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  answerApproval,
  readApproval,
  releaseApprovalClaim,
} from "@repo/database/models/agent-approvals";
import type { Agent } from "@repo/database/models/agent-store";
import type { StoreWriter } from "@repo/database/models/writer";
import { ALWAYS_ALLOW, alwaysAllowOf } from "@repo/features/agent-approval-model";
import {
  type AgentPendingApproval,
  APPROVAL_STATUS,
  APPROVAL_STATUS_OF_ANSWER,
  type ApprovalAnswerAnswer,
  type ApprovalAnswerRequest,
  type ApprovalStatus,
} from "@repo/features/agent-approval-wire";
import { failureKind } from "@repo/runtime/effect";
import { Clock, Effect, Option } from "effect";
import { afterResponse } from "../../http/after-response.js";
import {
  approvalSettled,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
} from "../../http/http-effect.js";
import { lapsedConfirmAnswered } from "../../inbox/confirm-thread.js";
import { DECISION_OF_ANSWER } from "../native-events/runner-approvals.js";
import { type ApprovalLine, RUNNER_ANSWER, runnerApprovalAnswered } from "./runtime-sessions.js";

function connectionStatusOf(ask: AgentPendingApproval, status: ApprovalStatus): ApprovalStatus {
  if (status !== APPROVAL_STATUS.ALLOWED_FOR_AGENT || alwaysAllowOf(ask) !== ALWAYS_ALLOW.NONE)
    return status;

  return APPROVAL_STATUS.ALLOWED;
}

const refusedAsItStands = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  approvalId: string,
): Effect.fn.Return<never, HostedRefusal, DatabaseServices> {
  const now = yield* hostedStoreOrUnavailable(readApproval(userId, agentId, approvalId));

  if (Option.isNone(now)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return yield* Effect.fail(approvalSettled(now.value.status));
});

export const answeredApproval = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  id: string,
  request: ApprovalAnswerRequest,
): Effect.fn.Return<ApprovalAnswerAnswer, HostedRefusal, DatabaseServices> {
  const approvalId = yield* pathUuid(id);

  const at = new Date(yield* Clock.currentTimeMillis);

  const claimed = yield* hostedStoreOrUnavailable(
    answerApproval({
      userId,
      agentId: agent.id,
      approvalId,
      status: APPROVAL_STATUS_OF_ANSWER[request.answer],
      at,
    }),
  );

  if (Option.isNone(claimed)) return yield* refusedAsItStands(userId, agent.id, approvalId);

  if (claimed.value.ask.connection !== undefined) {
    if (claimed.value.confirmedAt !== null) {
      yield* afterResponse(
        "a lapsed confirmation's Inbox answer",
        lapsedConfirmAnswered(
          writer,
          userId,
          agent,
          claimed.value.id,
          connectionStatusOf(claimed.value.ask, claimed.value.status),
        ),
      );
    }

    return {
      approval: {
        id: claimed.value.id,
        status: connectionStatusOf(claimed.value.ask, claimed.value.status),
      },
    };
  }

  const line: ApprovalLine = {
    type: INPUT_LINE.APPROVAL,
    requestId: claimed.value.requestId,
    decision: DECISION_OF_ANSWER[request.answer],
    ...(request.message === undefined ? undefined : { message: request.message }),
  };

  const released = (to: typeof APPROVAL_STATUS.PENDING | typeof APPROVAL_STATUS.EXPIRED) =>
    releaseApprovalClaim({ agentId: agent.id, approvalId, userId, to, at }).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`an answer's claim of an ask was not released: ${failureKind(failure)}`),
      ),
      Effect.asVoid,
      Effect.annotateLogs({ agentId: agent.id }),
      Effect.uninterruptible,
    );

  const reached = yield* Effect.uninterruptible(
    Effect.andThen(runnerApprovalAnswered(agent, line), (answer) =>
      answer === RUNNER_ANSWER.WRITTEN
        ? Effect.succeed(answer)
        : Effect.as(
            released(
              answer === RUNNER_ANSWER.NOT_LIVE ? APPROVAL_STATUS.EXPIRED : APPROVAL_STATUS.PENDING,
            ),
            answer,
          ),
    ),
  );

  if (reached === RUNNER_ANSWER.WRITTEN) {
    return { approval: { id: claimed.value.id, status: claimed.value.status } };
  }

  if (reached === RUNNER_ANSWER.FAILED) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  return yield* refusedAsItStands(userId, agent.id, approvalId);
});
