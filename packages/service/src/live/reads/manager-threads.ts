import { queryBuilder } from "@repo/database/core/query";
import { memberWorkspaceIds } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumns, chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { threadRead } from "@repo/database/schemas/thread-read";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  managerChatPinSync,
  managerChatReactionSync,
  memberSync,
  taskSync,
  threadReadSync,
  userSync,
} from "@repo/database/sync/tables";
import {
  MANAGER_CHAT_PINS_READ,
  MANAGER_CHAT_PINS_SHOWN,
  MANAGER_THREAD_REPLIES_SHOWN,
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
} from "@repo/features/manager-threads-live";
import { and, desc, eq, exists, isNull, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import {
  THREAD_COLUMNS,
  THREAD_LAST_ACTIVE,
  THREAD_LATEST_SEQ,
  THREAD_PINNED_AT,
  THREAD_ROOT,
  threadMentionsUnreadFor,
  threadReminderFor,
  threadsMemberIsIn,
  threadsPinnedOn,
  threadUnreadFor,
} from "../../inbox/manager-threads.js";
import { bindLiveRead, liveRowsStatement, outerJoined, ownOrder } from "../live-read-binding.js";
import { managerChatMessageColumns, SLACK_MIRRORED, settlesAsk } from "../manager-chat-rows.js";
import { admitManager } from "./manager-chat.js";

const SEQ = /^\d{1,15}$/u;

const LATER_REPLY_TABLE = alias(inboxMessage, "later_reply");

const LATER_REPLY = chatColumnsOf(LATER_REPLY_TABLE);

function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? sql`${THREAD_LATEST_SEQ} < ${Number(before)}` : sql`false`;
}

function pageOf(userId: string, before: string) {
  return threadsMemberIsIn(
    userId,
    { agentId: THREAD_ROOT.agentId, rootId: THREAD_ROOT.id },
    { before: beforeOf(before) },
  )
    .orderBy(desc(THREAD_LATEST_SEQ), THREAD_ROOT.agentId, THREAD_ROOT.id)
    .limit(MANAGER_THREADS_PAGE + 1);
}

function threadColumns(userId: string) {
  const { reply, readThrough } = THREAD_COLUMNS;

  return {
    columns: {
      agentId: THREAD_ROOT.agentId,
      rootId: THREAD_ROOT.id,
      rootSeq: sql<number>`(${THREAD_ROOT.seq})::float8`,
      latestSeq: THREAD_LATEST_SEQ,
      replyCount: sql<number>`(count(${reply.seq}))::int`,
      managerTitle: agentTable.title,
      managerFace: agentTable.face,
      unread: threadUnreadFor(userId),
      mentionsUnread: threadMentionsUnreadFor(userId),
      markedUnread: sql<boolean>`coalesce(${threadRead.markedUnread}, false)`,
      remindMessageId: threadReminderFor(userId).chatId,
    },
    instants: {
      lastActivityAt: THREAD_LAST_ACTIVE,
      readThrough,
      remindAt: threadReminderFor(userId).remindAt,
      remindThrough: sql<Date | null>`null::timestamptz`,
      doneThrough: outerJoined(threadRead.doneThrough),
    },
  };
}

function threadsStatement(userId: string, before: string) {
  return liveRowsStatement(
    MANAGER_THREADS_READ.parts.threads,
    { ordered: false, ...threadColumns(userId) },
    (selection) =>
      ownOrder(
        threadsMemberIsIn(userId, selection, { before: beforeOf(before) })
          .orderBy(desc(THREAD_LATEST_SEQ), THREAD_ROOT.agentId, THREAD_ROOT.id)
          .limit(MANAGER_THREADS_PAGE + 1),
      ),
  );
}

const AMONG_LATEST_REPLIES = sql`(${queryBuilder
  .select({ later: sql`count(*)` })
  .from(LATER_REPLY_TABLE)
  .where(
    and(
      eq(LATER_REPLY.agentId, chatColumns.agentId),
      eq(LATER_REPLY.threadRoot, chatColumns.threadRoot),
      sql`${LATER_REPLY.seq} > ${chatColumns.seq}`,
      sql`not ${settlesAsk(LATER_REPLY_TABLE)}`,
    ),
  )}) < ${MANAGER_THREAD_REPLIES_SHOWN}`;

const ASK_KEYED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(inboxItem)
    .where(and(eq(inboxItem.agentId, chatColumns.agentId), eq(inboxItem.key, chatColumns.id))),
);

function messagesStatement(userId: string, before: string) {
  const { columns, instants } = managerChatMessageColumns(userId);
  const inPage = sql`(${chatColumns.agentId}, coalesce(${chatColumns.threadRoot}, ${chatColumns.id})) in (${pageOf(userId, before)})`;

  return liveRowsStatement(
    MANAGER_THREADS_READ.parts.messages,
    {
      columns: { agentId: chatColumns.agentId, ...columns, slackMirrored: SLACK_MIRRORED },
      instants,
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxMessage)
        .where(
          and(
            inPage,
            sql`not ${settlesAsk(inboxMessage)}`,
            or(isNull(chatColumns.threadRoot), AMONG_LATEST_REPLIES, ASK_KEYED),
          ),
        ),
  );
}

const PINNED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(managerChatPin)
    .where(
      and(
        eq(managerChatPin.agentId, chatColumns.agentId),
        eq(managerChatPin.messageId, chatColumns.id),
      ),
    ),
);

function pinnedPageOf(userId: string, agentId: string) {
  return threadsPinnedOn(userId, agentId, {
    agentId: THREAD_ROOT.agentId,
    rootId: THREAD_ROOT.id,
  })
    .orderBy(desc(THREAD_PINNED_AT), desc(THREAD_ROOT.seq))
    .limit(MANAGER_CHAT_PINS_SHOWN);
}

function pinnedThreadsStatement(userId: string, agentId: string) {
  const { columns, instants } = threadColumns(userId);

  return liveRowsStatement(
    MANAGER_CHAT_PINS_READ.parts.threads,
    { ordered: false, columns, instants: { ...instants, pinnedAt: THREAD_PINNED_AT } },
    (selection) =>
      ownOrder(
        threadsPinnedOn(userId, agentId, selection)
          .orderBy(desc(THREAD_PINNED_AT), desc(THREAD_ROOT.seq))
          .limit(MANAGER_CHAT_PINS_SHOWN),
      ),
  );
}

function pinnedMessagesStatement(userId: string, agentId: string) {
  const { columns, instants } = managerChatMessageColumns(userId);
  const inPage = sql`(${chatColumns.agentId}, coalesce(${chatColumns.threadRoot}, ${chatColumns.id})) in (${pinnedPageOf(userId, agentId)})`;

  return liveRowsStatement(
    MANAGER_CHAT_PINS_READ.parts.messages,
    {
      columns: { agentId: chatColumns.agentId, ...columns, slackMirrored: SLACK_MIRRORED },
      instants,
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxMessage)
        .where(
          and(
            eq(chatColumns.agentId, agentId),
            inPage,
            sql`not ${settlesAsk(inboxMessage)}`,
            or(isNull(chatColumns.threadRoot), AMONG_LATEST_REPLIES, ASK_KEYED, PINNED),
          ),
        ),
  );
}

function topicsOf(userId: string) {
  return Effect.map(memberWorkspaceIds(userId), (workspaceIds): readonly SyncTopic[] => [
    [TOPIC.ACCOUNT, userId],
    ...workspaceIds.map((workspaceId): SyncTopic => [TOPIC.WORKSPACE_MANAGER_CHATS, workspaceId]),
  ]);
}

export const managerThreadsRead = bindLiveRead(MANAGER_THREADS_READ, {
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    agentSync,
    memberSync,
    userSync,
    threadReadSync,
    laterItemSync,
    inboxItemSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId }) => topicsOf(userId),
  statements: ({ userId, before }) => ({
    threads: threadsStatement(userId, before),
    messages: messagesStatement(userId, before),
  }),
});

export const managerChatPinsRead = bindLiveRead(MANAGER_CHAT_PINS_READ, {
  reads: [
    inboxMessageSync,
    managerChatReactionSync,
    managerChatPinSync,
    agentSync,
    memberSync,
    userSync,
    threadReadSync,
    laterItemSync,
    inboxItemSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({
    threads: pinnedThreadsStatement(userId, id),
    messages: pinnedMessagesStatement(userId, id),
  }),
  admit: admitManager,
});
