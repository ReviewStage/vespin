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
} from "@repo/features/agent-approval-wire";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { cutText, type WireRecord } from "@repo/wire";
import { Clock, DateTime, Duration, Effect, Option, Schedule } from "effect";
import { keptApprovalInput } from "../agents/native-events/runner-approvals.js";
import type { AdmittedConversation } from "../agents/sessions/admitted-conversation.js";
import type { McpConfirmation } from "./mcp-tools.js";

export const CONNECTION_CONFIRM = {
  WITHIN: Duration.minutes(5),
  POLL: Duration.seconds(1),
  MAX_ROUNDS: 3,
} as const;

const CONFIRMATION_CHOICE = {
  ALLOW_ONCE: "ALLOW_ONCE",
  DENY_ONCE: "DENY_ONCE",
} as const;

const CHOICE_OF_STATUS = {
  [APPROVAL_STATUS.PENDING]: undefined,
  [APPROVAL_STATUS.ALLOWED]: CONFIRMATION_CHOICE.ALLOW_ONCE,
  [APPROVAL_STATUS.ALLOWED_FOR_AGENT]: CONFIRMATION_CHOICE.ALLOW_ONCE,
  [APPROVAL_STATUS.DENIED]: CONFIRMATION_CHOICE.DENY_ONCE,
  [APPROVAL_STATUS.EXPIRED]: undefined,
} as const satisfies Record<ApprovalStatus, string | undefined>;

const KEPT_STATUS = {
  [APPROVAL_STATUS.PENDING]: APPROVAL_STATUS.EXPIRED,
  [APPROVAL_STATUS.ALLOWED]: APPROVAL_STATUS.ALLOWED,
  [APPROVAL_STATUS.ALLOWED_FOR_AGENT]: APPROVAL_STATUS.ALLOWED,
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

export type MemberChoice =
  | { readonly answered: true; readonly choice: string }
  | { readonly answered: false };

const UNANSWERED: MemberChoice = { answered: false };

function titleOf(call: ConfirmedCall, confirming: McpConfirmation): string {
  const asked =
    confirming.question ?? `${INTEGRATION_NAME[call.provider]} asks you to confirm this`;

  return cutText(asked, APPROVAL_BOUNDS.MAX_TEXT_CHARS);
}

function settledOf(read: Option.Option<AskedApprovalAnswer>): boolean {
  return Option.exists(read, (answer) => answer.status !== APPROVAL_STATUS.PENDING);
}

function answerOf(
  conversationId: string,
  requestId: string,
  within: Duration.Duration,
): Effect.Effect<ApprovalStatus, StoreFailure, DatabaseServices> {
  const read = readAskedApproval(conversationId, requestId);

  const settled = read.pipe(
    Effect.repeat({ schedule: Schedule.spaced(CONNECTION_CONFIRM.POLL), until: settledOf }),
    Effect.timeoutOption(within),
  );

  return Effect.gen(function* () {
    const heard = Option.flatten(yield* settled);

    if (Option.isSome(heard)) return heard.value.status;
    const at = yield* DateTime.nowAsDate;

    if (yield* expireAskedApproval(conversationId, requestId, at)) return APPROVAL_STATUS.EXPIRED;
    const late = yield* read;

    return Option.match(late, {
      onNone: () => APPROVAL_STATUS.EXPIRED,
      onSome: (answer) => answer.status,
    });
  });
}

export function memberChoice(
  admitted: AdmittedConversation,
  call: ConfirmedCall,
  confirming: McpConfirmation,
  deadline: number,
): Effect.Effect<MemberChoice, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { conversationId } = admitted.target;
    const [turnId] = yield* runningTurnIds(conversationId);
    const now = yield* Clock.currentTimeMillis;

    if (turnId === undefined || now >= deadline) return UNANSWERED;
    const requestId = randomUUID();

    const asked = yield* recordApprovalAsked({
      conversationId,
      turnId,
      requestId,
      toolUseId: call.toolUseId ?? requestId,
      subagentId: null,
      toolName: mcpToolName(call.connectionName, call.tool),
      title: titleOf(call, confirming),
      description: cutText(confirming.message, APPROVAL_BOUNDS.MAX_TEXT_CHARS),
      input: keptApprovalInput(call.input),
      commandPrefix: null,
      connection: call.connectionName,
      at: new Date(now),
    });

    if (!asked) return UNANSWERED;
    const status = yield* answerOf(conversationId, requestId, Duration.millis(deadline - now));
    const at = yield* DateTime.nowAsDate;

    yield* settleApprovalByRunner({
      conversationId,
      requestId,
      status: KEPT_STATUS[status],
      settledBy:
        status === APPROVAL_STATUS.EXPIRED ? APPROVAL_SETTLED_BY.ENDED : APPROVAL_SETTLED_BY.MEMBER,
      at,
    });

    const choice = CHOICE_OF_STATUS[status];

    return choice === undefined ? UNANSWERED : { answered: true, choice };
  });
}
