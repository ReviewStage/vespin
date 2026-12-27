import { randomUUID } from "node:crypto";
import { mcpToolName } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { runningTurnIds } from "@repo/database/models/abandoned-turns";
import {
  type AskedApprovalAnswer,
  expireAskedApproval,
  readAskedApproval,
  recordApprovalAsked,
  settleApprovalByRunner,
} from "@repo/database/models/agent-approvals";
import {
  APPROVAL_BOUNDS,
  APPROVAL_SETTLED_BY,
  APPROVAL_STATUS,
  type ApprovalStatus,
  CONNECTION_CHOICE,
} from "@repo/features/agent-approval-wire";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { markdownPlainText } from "@repo/features/markdown-plain-text";
import { cutText, type WireRecord } from "@repo/wire";
import { DateTime, Duration, Effect, Option, Schedule } from "effect";
import { keptApprovalInput } from "../agents/native-events/runner-approvals.js";
import type { AdmittedConversation } from "../agents/sessions/admitted-conversation.js";
import type { McpConfirmation } from "./mcp-tools.js";

export const CONNECTION_CONFIRM = {
  WITHIN: Duration.minutes(5),
  POLL: Duration.seconds(1),
  MAX_READ_CHARS: APPROVAL_BOUNDS.MAX_TEXT_CHARS * 2,
} as const;

const CHOICE_OF_STATUS = {
  [APPROVAL_STATUS.PENDING]: undefined,
  [APPROVAL_STATUS.ALLOWED]: CONNECTION_CHOICE.ALLOW_ONCE,
  [APPROVAL_STATUS.ALLOWED_FOR_AGENT]: CONNECTION_CHOICE.ALLOW_OWNER_ALWAYS,
  [APPROVAL_STATUS.DENIED]: CONNECTION_CHOICE.DENY_ONCE,
  [APPROVAL_STATUS.EXPIRED]: undefined,
} as const satisfies Record<ApprovalStatus, string | undefined>;

const KEPT_STATUS = {
  [APPROVAL_STATUS.PENDING]: APPROVAL_STATUS.EXPIRED,
  [APPROVAL_STATUS.ALLOWED]: APPROVAL_STATUS.ALLOWED,
  [APPROVAL_STATUS.ALLOWED_FOR_AGENT]: APPROVAL_STATUS.ALLOWED_FOR_AGENT,
  [APPROVAL_STATUS.DENIED]: APPROVAL_STATUS.DENIED,
  [APPROVAL_STATUS.EXPIRED]: APPROVAL_STATUS.EXPIRED,
} as const satisfies Record<ApprovalStatus, ApprovalStatus>;

export interface ConfirmedCall {
  readonly connectionName: string;
  readonly provider: IntegrationProvider;
  readonly tool: string;
  readonly input: WireRecord;
  readonly toolUseId: string | undefined;
}

function plainText(markdown: string): string {
  const read = cutText(markdown, CONNECTION_CONFIRM.MAX_READ_CHARS);

  return cutText(markdownPlainText(read), APPROVAL_BOUNDS.MAX_TEXT_CHARS);
}

function titleOf(call: ConfirmedCall, confirming: McpConfirmation): string {
  const asked =
    confirming.question ?? `${INTEGRATION_NAME[call.provider]} asks you to confirm this`;

  return plainText(asked);
}

function offeredStatus(status: ApprovalStatus, confirming: McpConfirmation): ApprovalStatus {
  const always = CHOICE_OF_STATUS[APPROVAL_STATUS.ALLOWED_FOR_AGENT];

  if (status !== APPROVAL_STATUS.ALLOWED_FOR_AGENT || confirming.choices.includes(always)) {
    return status;
  }

  return APPROVAL_STATUS.ALLOWED;
}

function settledOf(read: Option.Option<AskedApprovalAnswer>): boolean {
  return Option.exists(read, (answer) => answer.status !== APPROVAL_STATUS.PENDING);
}

function answerOf(
  conversationId: string,
  requestId: string,
): Effect.Effect<ApprovalStatus, StoreFailure, DatabaseServices> {
  const read = readAskedApproval(conversationId, requestId);

  return Effect.gen(function* () {
    yield* read.pipe(
      Effect.repeat({ schedule: Schedule.spaced(CONNECTION_CONFIRM.POLL), until: settledOf }),
      Effect.timeoutOption(CONNECTION_CONFIRM.WITHIN),
    );
    yield* expireAskedApproval(conversationId, requestId, yield* DateTime.nowAsDate);
    const answer = yield* read;

    return Option.match(answer, {
      onNone: () => APPROVAL_STATUS.EXPIRED,
      onSome: ({ status }) => status,
    });
  });
}

export function memberChoice(
  admitted: AdmittedConversation,
  call: ConfirmedCall,
  confirming: McpConfirmation,
): Effect.Effect<string | undefined, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { conversationId } = admitted.target;
    const [turnId] = yield* runningTurnIds(conversationId);

    if (turnId === undefined) return undefined;
    const requestId = randomUUID();
    const at = yield* DateTime.nowAsDate;

    const asked = yield* recordApprovalAsked({
      conversationId,
      turnId,
      requestId,
      toolUseId: call.toolUseId ?? requestId,
      subagentId: null,
      toolName: mcpToolName(call.connectionName, call.tool),
      title: titleOf(call, confirming),
      description: plainText(confirming.message),
      input: keptApprovalInput(call.input),
      commandPrefix: null,
      connection: call.connectionName,
      choices: confirming.choices,
      at,
    });

    if (!asked) return undefined;
    const status = offeredStatus(yield* answerOf(conversationId, requestId), confirming);

    yield* settleApprovalByRunner({
      conversationId,
      requestId,
      status: KEPT_STATUS[status],
      settledBy:
        status === APPROVAL_STATUS.EXPIRED ? APPROVAL_SETTLED_BY.ENDED : APPROVAL_SETTLED_BY.MEMBER,
      at: yield* DateTime.nowAsDate,
    });

    return CHOICE_OF_STATUS[status];
  });
}
