import { readAgentMessageReactions } from "@repo/database/models/agent-message-reactions";
import type { Agent } from "@repo/database/models/agent-store";
import { childTitlesOf } from "@repo/database/models/child-titles";
import { readRewoundRevision } from "@repo/database/models/conversation-rewind";
import { childConversationId } from "@repo/database/models/ids";
import { listStandingVoiceCalls } from "@repo/database/models/voice-calls";
import type { ConversationTarget } from "@repo/database/models/writer";
import type { TranscriptHead } from "@repo/features/agent-transcript-live";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { agentName } from "@repo/features/model-label";
import { Clock, Effect } from "effect";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import { agentStartOf, startedBlank } from "./coder-host/status.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import {
  conversationStatusNow,
  delegationNow,
  delegationWithEdge,
  type TranscriptPage,
  transcriptHeadOf,
} from "./coder-host/transcript.js";

export function pageSeenBy(page: TranscriptPage, reader: string, owner: string): TranscriptPage {
  if (page.hostAsleep?.host === undefined || reader === owner) return page;

  return { ...page, hostAsleep: {} };
}

export function transcriptHeadOfPage(page: TranscriptPage, title: string | null): TranscriptHead {
  return {
    status: page.status,
    ...(page.runStartedAt === undefined ? undefined : { runStartedAt: page.runStartedAt }),
    ...(page.delegations === undefined ? undefined : { delegations: page.delegations }),
    ...(page.subagentTitles === undefined ? undefined : { subagentTitles: page.subagentTitles }),
    ...(page.subagents === undefined ? undefined : { subagents: page.subagents }),
    title,
    ...(page.failureReason === undefined ? undefined : { failureReason: page.failureReason }),
    ...(page.hostLost === undefined ? undefined : { hostLost: page.hostLost }),
    ...(page.hostAsleep === undefined ? undefined : { hostAsleep: page.hostAsleep }),
    ...(page.usage === undefined ? undefined : { usage: page.usage }),
    ...(page.payer === undefined ? undefined : { payer: page.payer }),
    ...(page.payerSubscriptionId === undefined
      ? undefined
      : { payerSubscriptionId: page.payerSubscriptionId }),
    ...(page.context === undefined ? undefined : { context: page.context }),
    ...(page.queue === undefined ? undefined : { queue: page.queue }),
    ...(page.launch === undefined ? undefined : { launch: page.launch }),
    ...(page.launchUnstarted === undefined ? undefined : { launchUnstarted: page.launchUnstarted }),
    ...(page.boot === undefined ? undefined : { boot: page.boot }),
    ...(page.switchReach === undefined ? undefined : { switchReach: page.switchReach }),
  };
}

const standingCallsOf = (userId: string, agentId: string) =>
  Effect.map(listStandingVoiceCalls(userId, agentId), (rows) =>
    rows.length === 0
      ? undefined
      : {
          calls: rows.map((row) => ({
            callId: row.id,
            callerId: row.callerId,
            startedAt: row.startedAt.getTime(),
          })),
        },
  );

const messageReactionsOf = (readerId: string, agentId: string) =>
  Effect.map(readAgentMessageReactions(readerId, agentId), (rows) =>
    rows.length === 0
      ? undefined
      : {
          reactions: rows.map((row) => ({
            messageId: row.lineId,
            kind: row.kind,
            emoji: row.emoji,
            agentId: row.reactorAgentId,
            name: agentName({ title: row.reactorTitle, model: row.reactorModel }),
            model: row.reactorModel,
            ...(row.reactorFace === null ? undefined : { face: row.reactorFace }),
          })),
        },
  );

export const agentBesideOf = (readerId: string, agentId: string) =>
  Effect.map(
    Effect.all([standingCallsOf(readerId, agentId), messageReactionsOf(readerId, agentId)], {
      concurrency: "unbounded",
    }),
    ([calls, reactions]) => ({ ...calls, ...reactions }),
  );

export const agentTranscriptHead = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  target: ConversationTarget,
) {
  const standing = { createdAt: agent.createdAt, blank: startedBlank(agent) };

  const { head, rewound, calls } = yield* hostedStoreOrUnavailable(
    Effect.all(
      {
        head: transcriptHeadOf(target, CODER_TOOL_SET, standing, agent),
        rewound: readRewoundRevision(target),
        calls: agentBesideOf(userId, agent.id),
      },
      { concurrency: "unbounded" },
    ),
  );

  return {
    ...transcriptHeadOfPage(pageSeenBy(head.page, userId, agent.userId), agent.title),
    ...(head.wakeIn === undefined ? undefined : { wakeIn: head.wakeIn }),
    ...calls,
    ...(rewound === undefined ? undefined : { rewound }),
  };
});

export const workerTranscriptHead = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
  target: ConversationTarget,
  callId: string,
) {
  const conversationId = childConversationId(target.conversationId, callId);

  const { read, graceEdge } = yield* hostedStoreOrUnavailable(
    delegationWithEdge(target, conversationId, agentStartOf(agent)),
  );

  if (read.delegation === undefined) {
    if (!read.agentRuns) return { status: AGENT_STATUS.CANCELED, title: null };
    const now = yield* Clock.currentTimeMillis;

    return {
      status: AGENT_STATUS.STARTING,
      title: null,
      ...(graceEdge === undefined ? undefined : { wakeIn: Math.max(1, graceEdge - now) }),
    };
  }

  const worker = { userId: agent.userId, conversationId };
  const started = { createdAt: read.delegation.createdAt };

  const { head, titles, rewound } = yield* hostedStoreOrUnavailable(
    Effect.all(
      {
        head: transcriptHeadOf(worker, CODER_TOOL_SET, started),
        titles: childTitlesOf(target, [conversationId]),
        rewound: readRewoundRevision(worker),
      },
      { concurrency: "unbounded" },
    ),
  );

  return {
    ...transcriptHeadOfPage(head.page, titles.get(conversationId) ?? null),
    ...(head.wakeIn === undefined ? undefined : { wakeIn: head.wakeIn }),
    ...(rewound === undefined ? undefined : { rewound }),
  };
});

export const workerStatusNow = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
  target: ConversationTarget,
  callId: string,
) {
  const conversationId = childConversationId(target.conversationId, callId);
  const read = yield* delegationNow(target, conversationId, agentStartOf(agent));

  if (read.delegation === undefined) return read.agentRuns ? AGENT_STATUS.STARTING : undefined;

  return yield* conversationStatusNow(
    { userId: agent.userId, conversationId },
    { createdAt: read.delegation.createdAt },
  );
});
