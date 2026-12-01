/**
 * manager-threads.ts -- one page of the Manager chat threads the account is in, across every Manager it reaches, bound: its statements, the tables they read, the topics that wake it.
 *
 * The threads are those `threadsMemberIsIn` names (`inbox/manager-threads.ts`),
 * the latest active first, one past a page, before the `seq` the read names
 * where it names one; the messages are each page thread's root, its latest
 * replies, and every older reply an Inbox item of its Manager is keyed by,
 * the way a Manager's ask is kept, so a reader finds the thread an ask
 * stands in however long ago it was asked: the chat read's message rows
 * (`managerChatMessageColumns`) with their Manager beside them. A reader
 * that draws the latest replies alone takes the last of them, so the older
 * ask's rows change nothing it draws. It reads no clock, as a live read must
 * (`live-statement.ts`): a reminder comes as stored, and the reader weighs
 * it against its own.
 *
 * It is woken on the account's topic, which its marks of threads, an Inbox
 * item of any of its workspaces, and its memberships name; on each
 * Manager's topic it reaches, which a message, a reaction, and an Inbox
 * item or message of that Manager name; and on each of its workspaces'
 * Manager chats, which a message of any Manager there names, a new
 * Manager's first among them, so the next request looks the Managers up
 * again. Note that it is not woken on the workspace's own topic, which
 * every task, agent, turn, and sandbox write names: a task or a teammate's
 * membership moving who an ask waits on shows at the hold's end, within
 * 25 s, or sooner with the next write it wakes on.
 */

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
} from "@repo/database/sync/tables";
import {
  MANAGER_THREAD_REPLIES_SHOWN,
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
} from "@repo/features/manager-threads-live";
import { and, desc, eq, exists, isNull, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { REACTIONS_LIVE } from "../../agents/reaction-emoji.js";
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
import { managerChatMessageColumns } from "../manager-chat-rows.js";

/** A `seq` as its query spells it: a whole number, which the chat's identity never passes the safe range of. */
const SEQ = /^\d{1,15}$/u;

/** A later reply of the same thread, under a name of its own, which a reply is counted among the latest by. */
const LATER_REPLY = alias(managerChatMessage, "later_reply");

/** The condition the page stands before: none where the read names no `before`, the threads last active before it where it spells a `seq`, and none at all where it spells something else. */
function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? sql`${THREAD_LATEST_SEQ} < ${Number(before)}` : sql`false`;
}

/** The page's threads, one past the page, by their Manager and root, the latest active first. */
function pageOf(userId: string, before: string) {
  return threadsMemberIsIn(
    userId,
    { agentId: THREAD_ROOT.agentId, rootId: THREAD_ROOT.id },
    { before: beforeOf(before) },
  )
    .orderBy(desc(THREAD_LATEST_SEQ), THREAD_ROOT.agentId, THREAD_ROOT.id)
    .limit(MANAGER_THREADS_PAGE + 1);
}

/** The page's threads, one past the page, each with its Manager, its counts, and the account's mark on it. */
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
          // Note that the page is taken by an order of its own, which the reader's declared order matches, and one row past it says an older page stands.
          .orderBy(desc(THREAD_LATEST_SEQ), THREAD_ROOT.agentId, THREAD_ROOT.id)
          .limit(MANAGER_THREADS_PAGE + 1),
      ),
  );
}

/** Whether the message is a reply among its thread's latest, fewer than `MANAGER_THREAD_REPLIES_SHOWN` written after it. */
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

/** Whether an Inbox item of the message's Manager is keyed by it, the way a Manager's ask in its chat is kept. */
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

/** The roots, latest replies, and asks' replies of the page's threads, each with its reactions, the account's own marked. */
function messagesStatement(userId: string, before: string) {
  // Note that every build that asks for a member's threads came after a reaction of any kind was read, so it is given every kind.
  const { columns, instants } = managerChatMessageColumns(userId, REACTIONS_LIVE.EVERY);
  // Note that a message stands in its thread by its own id where it is a root, else by the root it replies in.
  const inPage = sql`(${managerChatMessage.agentId}, coalesce(${managerChatMessage.threadRoot}, ${managerChatMessage.id})) in (${pageOf(userId, before)})`;

  return liveRowsStatement(
    MANAGER_THREADS_READ.parts.messages,
    { columns: { agentId: managerChatMessage.agentId, ...columns }, instants },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(managerChatMessage)
        // Note that the page bounds every row, an ask's older reply among them, so the read grows with the page alone.
        .where(
          and(inPage, or(isNull(managerChatMessage.threadRoot), AMONG_LATEST_REPLIES, ASK_KEYED)),
        ),
  );
}

/** The account's own topic, each Manager's it reaches, and each of its workspaces' Manager chats, looked up as the read is asked for. */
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
