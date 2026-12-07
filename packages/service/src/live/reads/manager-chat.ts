import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgentKind } from "@repo/database/models/agent-store";
import { agentReachableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member } from "@repo/database/schemas/auth";
import { chatColumns, chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  inboxMessageSync,
  managerChatPinSync,
  managerChatReactionSync,
  memberSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { presentedClient } from "@repo/features/client-identity";
import {
  MANAGER_CHAT_PAGE,
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_PINS_READ,
  MANAGER_CHAT_PINS_SHOWN,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_SETTLED_ROWS,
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
  settlesAsk,
} from "../manager-chat-rows.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";

const SEQ = /^\d{1,15}$/u;

function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? lt(chatColumns.seq, Number(before)) : sql`false`;
}

interface PageSpan {
  readonly from: SQL | undefined;
  readonly limit: number;
  readonly summarized: boolean;
}

function shownTo(settledRows: string): SQL | undefined {
  return settledRows === MANAGER_CHAT_SETTLED_ROWS.SERVED
    ? undefined
    : sql`not ${settlesAsk(inboxMessage)}`;
}

function settledRowsFor(request: Request): string {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= MANAGER_CHAT_SETTLED_ROWS.API_VERSION
    ? MANAGER_CHAT_SETTLED_ROWS.SERVED
    : "";
}

function chatSpan(before: string, paging: string, settledRows: string): PageSpan {
  return paging === MANAGER_CHAT_PAGING.TOP
    ? {
        from: and(isNull(chatColumns.threadRoot), beforeOf(before)),
        limit: MANAGER_CHAT_TOP_PAGE + 1,
        summarized: true,
      }
    : {
        from: and(beforeOf(before), shownTo(settledRows)),
        limit: MANAGER_CHAT_PAGE + 1,
        summarized: false,
      };
}

function threadSpans(agentId: string, message: string, before: string, settledRows: string) {
  const named = chatColumnsOf(alias(inboxMessage, "named"));

  const root = sql`coalesce((
    select coalesce(${named.threadRoot}, ${named.id}) from ${inboxMessage} as ${sql.identifier("named")}
    where ${named.agentId} = ${agentId} and ${named.id} = ${message}
  ), ${message})`;

  return {
    replies: {
      from: and(eq(chatColumns.threadRoot, root), beforeOf(before), shownTo(settledRows)),
      limit: MANAGER_CHAT_THREAD_PAGE + 1,
      summarized: false,
    } satisfies PageSpan,
    root: { from: eq(chatColumns.id, root), limit: 1, summarized: true } satisfies PageSpan,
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
          .from(inboxMessage)
          .innerJoin(agentTable, eq(agentTable.id, chatColumns.agentId))
          .innerJoin(
            member,
            and(eq(member.organizationId, agentTable.organizationId), eq(member.userId, userId)),
          )
          .where(
            and(
              eq(chatColumns.agentId, agentId),
              eq(agentTable.kind, AGENT_KIND.MANAGER),
              agentReachableBy(userId),
              span.from,
            ),
          )
          .orderBy(desc(chatColumns.seq))
          .limit(span.limit),
      ),
  );
}

function pageMessageIds(agentId: string, span: PageSpan) {
  const ids = queryBuilder
    .select({ id: chatColumns.id })
    .from(inboxMessage)
    .where(and(eq(chatColumns.agentId, agentId), span.from))
    .orderBy(desc(chatColumns.seq))
    .limit(span.limit);

  if (!span.summarized) return ids;

  return queryBuilder
    .select({ id: chatColumns.id })
    .from(inboxMessage)
    .where(
      and(
        eq(chatColumns.agentId, agentId),
        or(inArray(chatColumns.id, ids), inArray(chatColumns.threadRoot, ids)),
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
  inboxMessageSync,
  managerChatReactionSync,
  managerChatPinSync,
  agentSync,
  memberSync,
  userSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  ...SCOPE_INBOX_READS,
];

function pinnedSpan(agentId: string): PageSpan {
  const newest = queryBuilder
    .select({ id: managerChatPin.messageId })
    .from(managerChatPin)
    .innerJoin(
      inboxMessage,
      and(
        eq(chatColumns.agentId, managerChatPin.agentId),
        eq(chatColumns.id, managerChatPin.messageId),
      ),
    )
    .where(eq(managerChatPin.agentId, agentId))
    .orderBy(desc(managerChatPin.pinnedAt), desc(chatColumns.seq))
    .limit(MANAGER_CHAT_PINS_SHOWN);

  return {
    from: inArray(chatColumns.id, newest),
    limit: MANAGER_CHAT_PINS_SHOWN,
    summarized: true,
  };
}

function admitManager({ userId, id }: { readonly userId: string; readonly id: string }) {
  return Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgentKind(userId, id)), (kind) =>
    Option.contains(kind, AGENT_KIND.MANAGER) ? Effect.void : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
  );
}

export const managerChatRead = bindLiveRead(MANAGER_CHAT_READ, {
  reads: CHAT_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, before, paging, settledRows }) => {
    const span = chatSpan(before, paging, settledRows);

    return { messages: messagesStatement(userId, id, span), ...asksStatements(userId, id, span) };
  },
  serve: (_params, _query, request) => Effect.succeed({ settledRows: settledRowsFor(request) }),
  admitBeside: admitManager,
});

export const managerChatThreadRead = bindLiveRead(MANAGER_CHAT_THREAD_READ, {
  reads: CHAT_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, root, before, settledRows }) => {
    const spans = threadSpans(id, root, before, settledRows);

    const replies = queryBuilder
      .select({ id: chatColumns.id })
      .from(inboxMessage)
      .where(and(eq(chatColumns.agentId, id), spans.replies.from))
      .orderBy(desc(chatColumns.seq))
      .limit(spans.replies.limit);

    const asked: PageSpan = {
      from: or(inArray(chatColumns.id, replies), spans.root.from),
      limit: spans.replies.limit + 1,
      summarized: false,
    };

    return {
      messages: messagesStatement(userId, id, spans.replies),
      root: messagesStatement(userId, id, spans.root),
      ...asksStatements(userId, id, asked),
    };
  },
  serve: (_params, _query, request) => Effect.succeed({ settledRows: settledRowsFor(request) }),
  admitBeside: admitManager,
});

export const managerChatPinsRead = bindLiveRead(MANAGER_CHAT_PINS_READ, {
  reads: CHAT_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ messages: messagesStatement(userId, id, pinnedSpan(id)) }),
  admit: admitManager,
});
