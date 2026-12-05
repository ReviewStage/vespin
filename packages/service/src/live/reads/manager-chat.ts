import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { agentReachableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member } from "@repo/database/schemas/auth";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerChatMessageSync,
  managerChatReactionSync,
  memberSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  MANAGER_CHAT_PAGE,
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_PAGE,
  MANAGER_CHAT_THREAD_READ,
  MANAGER_CHAT_TOP_PAGE,
} from "@repo/features/manager-chat-live";
import { and, desc, eq, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { chatAskLiveStatements } from "../../inbox/inbox-store.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";
import {
  managerChatMessageColumns,
  managerChatThreadColumns,
  SLACK_MIRRORED,
} from "../manager-chat-rows.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";

const SEQ = /^\d{1,15}$/u;

function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? lt(managerChatMessage.seq, Number(before)) : sql`false`;
}

interface PageSpan {
  readonly from: SQL | undefined;
  readonly limit: number;
  readonly summarized: boolean;
}

function chatSpan(before: string, paging: string): PageSpan {
  return paging === MANAGER_CHAT_PAGING.TOP
    ? {
        from: and(isNull(managerChatMessage.threadRoot), beforeOf(before)),
        limit: MANAGER_CHAT_TOP_PAGE + 1,
        summarized: true,
      }
    : { from: beforeOf(before), limit: MANAGER_CHAT_PAGE + 1, summarized: false };
}

function threadSpans(agentId: string, message: string, before: string) {
  const named = alias(managerChatMessage, "named");

  const root = sql`coalesce((
    select coalesce(${named.threadRoot}, ${named.id}) from ${managerChatMessage} as ${sql.identifier("named")}
    where ${named.agentId} = ${agentId} and ${named.id} = ${message}
  ), ${message})`;

  return {
    replies: {
      from: and(eq(managerChatMessage.threadRoot, root), beforeOf(before)),
      limit: MANAGER_CHAT_THREAD_PAGE + 1,
      summarized: false,
    } satisfies PageSpan,
    root: { from: eq(managerChatMessage.id, root), limit: 1, summarized: true } satisfies PageSpan,
  };
}

function messagesStatement(userId: string, agentId: string, span: PageSpan) {
  const message = managerChatMessageColumns(userId);
  const thread = managerChatThreadColumns(span.summarized);

  return liveRowsStatement(
    MANAGER_CHAT_READ.parts.messages,
    {
      ordered: false,
      columns: { ...message.columns, ...thread.columns, slackMirrored: SLACK_MIRRORED },
      instants: { ...message.instants, ...thread.instants },
    },
    (selection) =>
      ownOrder(
        queryBuilder
          .select(selection)
          .from(managerChatMessage)
          .innerJoin(agentTable, eq(agentTable.id, managerChatMessage.agentId))
          .innerJoin(
            member,
            and(eq(member.organizationId, agentTable.organizationId), eq(member.userId, userId)),
          )
          .where(
            and(
              eq(managerChatMessage.agentId, agentId),
              eq(agentTable.kind, AGENT_KIND.MANAGER),
              agentReachableBy(userId),
              span.from,
            ),
          )
          .orderBy(desc(managerChatMessage.seq))
          .limit(span.limit),
      ),
  );
}

function pageMessageIds(agentId: string, span: PageSpan) {
  const ids = queryBuilder
    .select({ id: managerChatMessage.id })
    .from(managerChatMessage)
    .where(and(eq(managerChatMessage.agentId, agentId), span.from))
    .orderBy(desc(managerChatMessage.seq))
    .limit(span.limit);

  if (!span.summarized) return ids;

  return queryBuilder
    .select({ id: managerChatMessage.id })
    .from(managerChatMessage)
    .where(
      and(
        eq(managerChatMessage.agentId, agentId),
        or(inArray(managerChatMessage.id, ids), inArray(managerChatMessage.threadRoot, ids)),
      ),
    );
}

function asksStatements(userId: string, agentId: string, span: PageSpan) {
  const { items, messages, files } = chatAskLiveStatements(
    userId,
    agentId,
    pageMessageIds(agentId, span),
  );

  return { askItems: items, askMessages: messages, askFiles: files };
}

const CHAT_READS = [
  managerChatMessageSync,
  managerChatReactionSync,
  agentSync,
  memberSync,
  userSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  ...SCOPE_INBOX_READS,
];

function admitManager({ userId, id }: { readonly userId: string; readonly id: string }) {
  return Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
    Option.isSome(agent) && agent.value.kind === AGENT_KIND.MANAGER
      ? Effect.void
      : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
  );
}

export const managerChatRead = bindLiveRead(MANAGER_CHAT_READ, {
  reads: CHAT_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, before, paging }) => {
    const span = chatSpan(before, paging);

    return { messages: messagesStatement(userId, id, span), ...asksStatements(userId, id, span) };
  },
  admit: admitManager,
});

export const managerChatThreadRead = bindLiveRead(MANAGER_CHAT_THREAD_READ, {
  reads: CHAT_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, root, before }) => {
    const spans = threadSpans(id, root, before);

    const replies = queryBuilder
      .select({ id: managerChatMessage.id })
      .from(managerChatMessage)
      .where(and(eq(managerChatMessage.agentId, id), spans.replies.from))
      .orderBy(desc(managerChatMessage.seq))
      .limit(spans.replies.limit);

    const asked: PageSpan = {
      from: or(inArray(managerChatMessage.id, replies), spans.root.from),
      limit: spans.replies.limit + 1,
      summarized: false,
    };

    return {
      messages: messagesStatement(userId, id, spans.replies),
      root: messagesStatement(userId, id, spans.root),
      ...asksStatements(userId, id, asked),
    };
  },
  admit: admitManager,
});
