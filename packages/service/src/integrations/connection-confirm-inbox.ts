import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  answerApproval,
  listPendingApprovals,
  readApproval,
} from "@repo/database/models/agent-approvals";
import { readAgentHeaderOfConversation } from "@repo/database/models/agent-store";
import { APPROVAL_PRESS_WORDS } from "@repo/features/agent-approval-model";
import {
  type AgentPendingApproval,
  APPROVAL_STATUS,
  type ApprovalStatus,
  CONNECTION_CHOICE,
} from "@repo/features/agent-approval-wire";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxAsk,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { cutText } from "@repo/wire";
import { DateTime, Effect, Option, Result } from "effect";
import type { AdmittedConversation } from "../agents/sessions/admitted-conversation.js";
import { afterResponse } from "../http/after-response.js";
import { inboxRerankArmed } from "../inbox/inbox-rerank.js";
import { closeInboxItem, postInboxThread } from "../inbox/inbox-store.js";
import { pushThreadPost, pushThreadSettled } from "../push/inbox-pushes.js";

const CONFIRM_KEY_PREFIX = "confirm-";

const OFFERED = [
  {
    choice: CONNECTION_CHOICE.ALLOW_ONCE,
    label: APPROVAL_PRESS_WORDS.ALLOW,
    status: APPROVAL_STATUS.ALLOWED,
  },
  {
    choice: CONNECTION_CHOICE.ALLOW_OWNER_ALWAYS,
    label: APPROVAL_PRESS_WORDS.ALLOW_SENDERS,
    status: APPROVAL_STATUS.ALLOWED_FOR_AGENT,
  },
  {
    choice: CONNECTION_CHOICE.DENY_ONCE,
    label: APPROVAL_PRESS_WORDS.DENY,
    status: APPROVAL_STATUS.DENIED,
  },
] as const;

export function confirmThreadKey(approvalId: string): string {
  return `${CONFIRM_KEY_PREFIX}${approvalId}`;
}

export function confirmLabelOfStatus(status: ApprovalStatus): string | undefined {
  return OFFERED.find((each) => each.status === status)?.label;
}

function offeredOf(ask: AgentPendingApproval) {
  const choices: ReadonlySet<string> = new Set(ask.choices ?? []);

  return OFFERED.flatMap(({ choice, label }) => (choices.has(choice) ? [{ label }] : []));
}

function bodyOf(ask: AgentPendingApproval, provider: IntegrationProvider): string {
  const lead = ask.description === undefined ? [] : [ask.description];
  const name = INTEGRATION_NAME[provider];

  return [
    ...lead,
    `${name} held \`${ask.toolName}\` for the agent and no one answered in time. Your answer goes to the agent, which runs the call again if you allow it.`,
  ].join("\n\n");
}

const WITHDRAWN = "Answered on the agent's approval card before its hold ended.";

function headerOf(admitted: AdmittedConversation) {
  return readAgentHeaderOfConversation(admitted.caller, admitted.target.conversationId);
}

export function fileConfirmThread(
  admitted: AdmittedConversation,
  approvalId: string,
  provider: IntegrationProvider,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const agent = yield* headerOf(admitted);

    if (Option.isNone(agent)) return false;
    const { id: agentId, userId, taskId, organizationId } = agent.value;
    const approval = yield* readApproval(userId, agentId, approvalId);

    if (Option.isNone(approval)) return false;
    const { ask } = approval.value;
    const options = offeredOf(ask);

    if (options.length < 2) return false;

    const posted = yield* postInboxThread(
      { userId, taskId, agentId },
      {
        key: confirmThreadKey(approvalId),
        title: cutText(ask.title, INBOX_BOUNDS.MAX_TITLE_CHARS),
        body: bodyOf(ask, provider),
        ask: { type: INBOX_ASK.DECIDE, options },
        needsReply: true,
      },
    ).pipe(Effect.catchTag("BlobStoreFailure", Effect.die));

    if (Result.isFailure(posted)) {
      yield* Effect.logWarning("a lapsed confirmation was not posted to the Inbox", {
        refusal: posted.failure,
      });

      return false;
    }

    const item = posted.success;
    yield* afterResponse(
      "a lapsed confirmation's push",
      pushThreadPost({ item, asked: true, taskId, workspaceId: organizationId }),
    );
    const waitsOn = item.waitsOn?.userId;

    if (waitsOn !== undefined && item.status === INBOX_STATUS.OPEN) {
      yield* afterResponse(
        "a member's Inbox re-rank",
        inboxRerankArmed({ userId: waitsOn, workspaceId: organizationId }),
      );
    }

    return true;
  });
}

export function withdrawConfirmThread(
  admitted: AdmittedConversation,
  approvalId: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const agent = yield* headerOf(admitted);

    if (Option.isNone(agent)) return;
    const { id: agentId, userId } = agent.value;

    const closed = yield* closeInboxItem(
      { userId, agentId },
      confirmThreadKey(approvalId),
      WITHDRAWN,
    );

    if (Option.isSome(closed)) {
      yield* afterResponse("a withdrawn confirmation's push", pushThreadSettled(closed.value.id));
    }
  });
}

export function confirmThreadAnswered(
  userId: string,
  item: Pick<InboxItem, "agentId" | "key">,
  ask: InboxAsk | undefined,
  answers: InboxAnswers,
) {
  const label = answers.choices?.[0];
  const status = OFFERED.find((each) => each.label === label)?.status;

  if (ask?.type !== INBOX_ASK.DECIDE || status === undefined) return Effect.void;

  return Effect.gen(function* () {
    const pending = yield* listPendingApprovals(userId, item.agentId);
    const held = pending.find((each) => confirmThreadKey(each.id) === item.key);

    if (held === undefined) return;

    const answered = yield* answerApproval({
      userId,
      agentId: item.agentId,
      approvalId: held.id,
      status,
      at: yield* DateTime.nowAsDate,
    });

    if (Option.isNone(answered)) {
      yield* Effect.logWarning("a confirmation's Inbox answer found its card already settled");
    }
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a confirmation's Inbox answer was not kept: ${failure._tag}`),
    ),
  );
}
