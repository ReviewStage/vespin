import { queryBuilder } from "@repo/database/core/query";
import { memberWorkspaceIds } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { threadRead } from "@repo/database/schemas/thread-read";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  inboxItemSync,
  managerChatMessageSync,
  managerChatReactionSync,
  memberSync,
  taskSync,
  threadReadSync,
  userSync,
} from "@repo/database/sync/tables";
import {
  MANAGER_THREAD_REPLIES_SHOWN,
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
} from "@repo/features/manager-threads-live";
import { and, desc, eq, exists, isNull, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import {
  reachedManagerIds,
  THREAD_COLUMNS,
  THREAD_LAST_ACTIVE,
  THREAD_LATEST_SEQ,
  THREAD_ROOT,
  threadMentionsUnreadFor,
  threadsMemberIsIn,
  threadUnreadFor,
} from "../../inbox/manager-threads.js";
import { bindLiveRead, liveRowsStatement, outerJoined, ownOrder } from "../live-read-binding.js";
import { managerChatMessageColumns, SLACK_MIRRORED } from "../manager-chat-rows.js";

const SEQ = /^\d{1,15}$/u;

const LATER_REPLY = alias(managerChatMessage, "later_reply");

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

function threadsStatement(userId: string, before: string) {
  const { reply, readThrough } = THREAD_COLUMNS;

  return liveRowsStatement(
    MANAGER_THREADS_READ.parts.threads,
    {
      ordered: false,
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
        remindMessageId: outerJoined(threadRead.remindMessageId),
      },
      instants: {
        lastActivityAt: THREAD_LAST_ACTIVE,
        readThrough,
        remindAt: outerJoined(threadRead.remindAt),
        remindThrough: outerJoined(threadRead.remindThrough),
      },
    },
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
  .from(LATER_REPLY)
  .where(
    and(
      eq(LATER_REPLY.agentId, managerChatMessage.agentId),
      eq(LATER_REPLY.threadRoot, managerChatMessage.threadRoot),
      sql`${LATER_REPLY.seq} > ${managerChatMessage.seq}`,
    ),
  )}) < ${MANAGER_THREAD_REPLIES_SHOWN}`;

const ASK_KEYED = exists(
  queryBuilder
    .select({ one: sql`1` })
    .from(inboxItem)
    .where(
      and(
        eq(inboxItem.agentId, managerChatMessage.agentId),
        eq(inboxItem.key, managerChatMessage.id),
      ),
    ),
);

function messagesStatement(userId: string, before: string) {
  const { columns, instants } = managerChatMessageColumns(userId);
  const inPage = sql`(${managerChatMessage.agentId}, coalesce(${managerChatMessage.threadRoot}, ${managerChatMessage.id})) in (${pageOf(userId, before)})`;

  return liveRowsStatement(
    MANAGER_THREADS_READ.parts.messages,
    {
      columns: { agentId: managerChatMessage.agentId, ...columns, slackMirrored: SLACK_MIRRORED },
      instants,
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(managerChatMessage)
        .where(
          and(inPage, or(isNull(managerChatMessage.threadRoot), AMONG_LATEST_REPLIES, ASK_KEYED)),
        ),
  );
}

function topicsOf(userId: string) {
  return Effect.map(
    Effect.all([reachedManagerIds(userId), memberWorkspaceIds(userId)]),
    ([managers, workspaceIds]): readonly SyncTopic[] => [
      [TOPIC.ACCOUNT, userId],
      ...workspaceIds.map((workspaceId): SyncTopic => [TOPIC.WORKSPACE_MANAGER_CHATS, workspaceId]),
      ...managers.map((agentId): SyncTopic => [TOPIC.AGENT, agentId]),
    ],
  );
}

export const managerThreadsRead = bindLiveRead(MANAGER_THREADS_READ, {
  reads: [
    managerChatMessageSync,
    managerChatReactionSync,
    agentSync,
    memberSync,
    userSync,
    threadReadSync,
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
