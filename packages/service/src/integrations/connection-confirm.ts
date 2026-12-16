import { randomUUID } from "node:crypto";
import { mcpToolName } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { runningTurnIds } from "@repo/database/models/abandoned-turns";
import {
  type AskedApprovalAnswer,
  expireAskedApproval,
  lapseAskedApproval,
  readAskedApproval,
  recordConnectionAsked,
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
import { fileConfirmThread, withdrawConfirmThread } from "./connection-confirm-inbox.js";
import type { McpConfirmation } from "./mcp-tools.js";

export const CONNECTION_CONFIRM = {
  WITHIN: Duration.minutes(5),
  POLL: Duration.seconds(1),
  LATE_ALLOW_KEPT: Duration.hours(1),
} as const;

export const MEMBER_CHOICE = {
  ANSWERED: "answered",
  LAPSED: "lapsed",
} as const;

export type MemberChoice =
  | { readonly kind: typeof MEMBER_CHOICE.ANSWERED; readonly choice: string | undefined }
  | { readonly kind: typeof MEMBER_CHOICE.LAPSED };

const LAPSED: MemberChoice = { kind: MEMBER_CHOICE.LAPSED };

const UNANSWERED: MemberChoice = { kind: MEMBER_CHOICE.ANSWERED, choice: undefined };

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

function titleOf(call: ConfirmedCall, confirming: McpConfirmation): string {
  const asked =
    confirming.question ?? `${INTEGRATION_NAME[call.provider]} asks you to confirm this`;

  return cutText(markdownPlainText(asked), APPROVAL_BOUNDS.MAX_TEXT_CHARS);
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

const HOLD_LAPSED = "hold-lapsed";

interface HeldAsk {
  readonly admitted: AdmittedConversation;
  readonly approvalId: string;
  readonly requestId: string;
  readonly provider: IntegrationProvider;
}

function answerOf(
  held: HeldAsk,
): Effect.Effect<ApprovalStatus | typeof HOLD_LAPSED, StoreFailure, DatabaseServices> {
  const { conversationId } = held.admitted.target;
  const read = readAskedApproval(conversationId, held.requestId);

  const answer = Effect.map(read, (asked) =>
    Option.match(asked, {
      onNone: () => APPROVAL_STATUS.EXPIRED,
      onSome: ({ status }) => status,
    }),
  );

  return Effect.gen(function* () {
    yield* read.pipe(
      Effect.repeat({ schedule: Schedule.spaced(CONNECTION_CONFIRM.POLL), until: settledOf }),
      Effect.timeoutOption(CONNECTION_CONFIRM.WITHIN),
    );

    if (settledOf(yield* read)) return yield* answer;
    const filed = yield* fileConfirmThread(held.admitted, held.approvalId, held.provider);

    if (!filed) {
      yield* expireAskedApproval(conversationId, held.requestId, yield* DateTime.nowAsDate);

      return yield* answer;
    }

    const lapsed = yield* lapseAskedApproval(
      conversationId,
      held.requestId,
      yield* DateTime.nowAsDate,
    );

    if (Option.isSome(lapsed)) return HOLD_LAPSED;
    yield* withdrawConfirmThread(held.admitted, held.approvalId);

    return yield* answer;
  });
}

export function memberChoice(
  admitted: AdmittedConversation,
  call: ConfirmedCall,
  confirming: McpConfirmation,
): Effect.Effect<MemberChoice, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { conversationId } = admitted.target;
    const [turnId] = yield* runningTurnIds(conversationId);

    if (turnId === undefined) return UNANSWERED;
    const requestId = randomUUID();
    const at = yield* DateTime.nowAsDate;

    const asked = yield* recordConnectionAsked(
      {
        conversationId,
        turnId,
        requestId,
        toolUseId: call.toolUseId ?? requestId,
        subagentId: null,
        toolName: mcpToolName(call.connectionName, call.tool),
        title: titleOf(call, confirming),
        description: cutText(markdownPlainText(confirming.message), APPROVAL_BOUNDS.MAX_TEXT_CHARS),
        input: keptApprovalInput(call.input),
        commandPrefix: null,
        connection: call.connectionName,
        choices: confirming.choices,
        at,
      },
      DateTime.toDateUtc(
        DateTime.subtractDuration(DateTime.fromDateUnsafe(at), CONNECTION_CONFIRM.LATE_ALLOW_KEPT),
      ),
    );

    if (Option.isNone(asked.id)) return UNANSWERED;

    const answered = Option.isSome(asked.lateAllowed)
      ? asked.lateAllowed.value.status
      : yield* answerOf({
          admitted,
          approvalId: asked.id.value,
          requestId,
          provider: call.provider,
        });

    if (answered === HOLD_LAPSED) return LAPSED;
    const status = offeredStatus(answered, confirming);

    yield* settleApprovalByRunner({
      conversationId,
      requestId,
      status: KEPT_STATUS[status],
      settledBy:
        status === APPROVAL_STATUS.EXPIRED ? APPROVAL_SETTLED_BY.ENDED : APPROVAL_SETTLED_BY.MEMBER,
      at: yield* DateTime.nowAsDate,
    });

    return { kind: MEMBER_CHOICE.ANSWERED, choice: CHOICE_OF_STATUS[status] };
  });
}
