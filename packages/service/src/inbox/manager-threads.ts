/**
 * manager-threads.ts -- the Manager chat threads a member is in, across every Manager they reach: the rule that names them, the Managers it reads, and Mark all as read over them beside the Inbox's items.
 *
 * A thread is a root message of a Manager's chat with at least one reply
 * (`manager_chat_message` by `thread_root`), or a root an Inbox item of its
 * Manager is keyed by, the way a Manager's ask is kept, before any reply.
 * The member is in it where they wrote its root or a reply, where its words
 * mention them by their person link (`/person/<userId>)`, matched as the
 * words stand, so no column keeps it), or where an Inbox item keyed by one
 * of its messages waits on them, open or not, or was answered by them
 * (`askedOrAnsweredBy`), so answering an ask, which writes no message of
 * the chat's, leaves them in its thread. Only the
 * Managers they reach are read (`agentVisibleTo`), and their membership of
 * each Manager's workspace is joined, so a member taken out of one stops
 * reading its threads at once.
 *
 * A thread's mark is the member's own (`thread_read`), else their mark of
 * the whole chat (`agent_read`), as `readThreadMarks` reads it. It is
 * unread where they marked it so, or where a message of it someone else
 * wrote stands past that mark, every message where they made neither; and
 * it mentions them unread where such a message mentions them by their
 * person link (`threadMentionsUnreadFor`), which the Inbox counts as
 * needing them. An answered ask puts the member in its thread and nothing
 * more: what waits on them stays `waitingOnReader`'s. A
 * thread was last active at its newest reply, else at its root, whose `seq`
 * orders the threads of every chat at once. Nothing here reads the clock, so the live read
 * (`live/reads/manager-threads.ts`) holds the same rule.
 */

import { Database, queryBuilder } from "@repo/database/core/query";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { markThreadRead } from "@repo/database/models/thread-reads";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentRead } from "@repo/database/schemas/agent-read";
import { member } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { threadRead } from "@repo/database/schemas/thread-read";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, eq, exists, isNull, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { alias, type SelectedFields } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { askedOrAnsweredBy, type InboxStoreEffect, markInboxRead } from "./inbox-store.js";

/** A thread's root, under a name of its own, since its replies are read from the same table beside it. */
export const THREAD_ROOT = alias(managerChatMessage, "thread_root_message");

/** A thread's replies, under a name of their own. */
const THREAD_REPLY = alias(managerChatMessage, "thread_reply");

/** The newest reply's `seq`, else the root's for a thread of none yet, which orders the threads of every chat at once, read as a number rather than a `bigint`'s text. */
export const THREAD_LATEST_SEQ = sql<number>`(coalesce(max(${THREAD_REPLY.seq}), ${THREAD_ROOT.seq}))::float8`;

/** When the thread was last active: at its newest reply, else at its root. */
export const THREAD_LAST_ACTIVE = sql<Date>`coalesce(max(${THREAD_REPLY.createdAt}), ${THREAD_ROOT.createdAt})`;

/** The member's mark of the thread, else of its whole chat; null where they made neither. */
const READ_THROUGH = sql<Date | null>`coalesce(${threadRead.readThrough}, ${agentRead.readThrough})`;

/** Whether an Inbox item of the thread's Manager is keyed by the message, the way a Manager's ask in its chat is kept, and holds `also` where named. */
function askKeyedBy(messageId: SQLWrapper, also?: SQL): SQL {
  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(inboxItem)
      .where(
        and(eq(inboxItem.agentId, THREAD_ROOT.agentId), sql`${inboxItem.key} = ${messageId}`, also),
      ),
  );
}

/** Whether an ask keyed by the message waits on the member or was answered by them. */
function askOf(userId: string, messageId: SQLWrapper): SQL {
  return askKeyedBy(messageId, askedOrAnsweredBy(userId));
}

/** Whether the thread holds a reply, or its root carries an ask, which makes it a thread before any reply. */
const IS_THREAD = sql`(count(${THREAD_REPLY.seq}) > 0 or ${askKeyedBy(THREAD_ROOT.id)})`;

/** Whether the member is in the thread, over its root and its replies grouped: they wrote one of its messages, are mentioned in one, or are asked by, or answered, an ask keyed by one. */
function memberIsIn(userId: string): SQL {
  const mention = `/person/${userId})`;

  return sql`(
    ${THREAD_ROOT.authorUserId} = ${userId}
    or bool_or(${THREAD_REPLY.authorUserId} = ${userId})
    or strpos(${THREAD_ROOT.text}, ${mention}) > 0
    or bool_or(strpos(${THREAD_REPLY.text}, ${mention}) > 0)
    or ${askOf(userId, THREAD_ROOT.id)}
    or bool_or(${askOf(userId, THREAD_REPLY.id)})
  )`;
}

/** Whether the thread is unread for the member: marked so by hand, or holding a message past their mark that someone else wrote. */
export function threadUnreadFor(userId: string): SQL<boolean> {
  const past = sql`coalesce(${READ_THROUGH}, '-infinity'::timestamptz)`;

  // Note that a thread of no reply yet reads its replies' terms as null, so each is read as false.
  return sql<boolean>`(
    coalesce(${threadRead.markedUnread}, false)
    or (${THREAD_ROOT.createdAt} > ${past} and ${THREAD_ROOT.authorUserId} is distinct from ${userId})
    or coalesce(bool_or(${THREAD_REPLY.createdAt} > ${past} and ${THREAD_REPLY.authorUserId} is distinct from ${userId}), false)
  )`;
}

/**
 * Whether the thread mentions the member unread: a message of it someone
 * else wrote, past their mark, mentions them by their person link, matched
 * as the words stand, as the thread's membership reads a mention. A
 * thread they marked unread by hand mentions them only where such a message
 * does.
 */
export function threadMentionsUnreadFor(userId: string): SQL<boolean> {
  const past = sql`coalesce(${READ_THROUGH}, '-infinity'::timestamptz)`;
  const mention = `/person/${userId})`;

  return sql<boolean>`(
    (${THREAD_ROOT.createdAt} > ${past} and ${THREAD_ROOT.authorUserId} is distinct from ${userId} and strpos(${THREAD_ROOT.text}, ${mention}) > 0)
    or coalesce(bool_or(${THREAD_REPLY.createdAt} > ${past} and ${THREAD_REPLY.authorUserId} is distinct from ${userId} and strpos(${THREAD_REPLY.text}, ${mention}) > 0), false)
  )`;
}

/** What a thread's row may be selected from, beside the root, its Manager, and the member's marks: its replies, read through aggregates alone, none for a thread of no reply yet. */
export const THREAD_COLUMNS = {
  root: THREAD_ROOT,
  reply: THREAD_REPLY,
  readThrough: READ_THROUGH,
} as const;

/** Which threads of the member's a read takes: those of one workspace's Managers alone, those last active before a `seq`, and only those unread, each where named. */
export interface ThreadsNarrowed {
  readonly workspaceId?: string | undefined;
  readonly before?: SQL | undefined;
  readonly unreadOnly?: boolean;
}

/**
 * The member's threads, one row each, under `selection`, which reads the
 * root, its Manager (`agentTable`), the member's marks, and the replies
 * through aggregates alone (`THREAD_COLUMNS`), narrowed as `narrowed` says,
 * in no order: the caller orders and pages them.
 */
export function threadsMemberIsIn(
  userId: string,
  selection: SelectedFields,
  { workspaceId, before, unreadOnly = false }: ThreadsNarrowed = {},
) {
  return queryBuilder
    .select(selection)
    .from(THREAD_ROOT)
    .leftJoin(
      THREAD_REPLY,
      and(
        eq(THREAD_REPLY.agentId, THREAD_ROOT.agentId),
        eq(THREAD_REPLY.threadRoot, THREAD_ROOT.id),
      ),
    )
    .innerJoin(agentTable, eq(agentTable.id, THREAD_ROOT.agentId))
    .innerJoin(
      member,
      and(eq(member.organizationId, agentTable.organizationId), eq(member.userId, userId)),
    )
    .leftJoin(
      threadRead,
      and(
        eq(threadRead.userId, userId),
        eq(threadRead.agentId, THREAD_ROOT.agentId),
        eq(threadRead.threadKind, THREAD_KIND.MANAGER_CHAT),
        eq(threadRead.threadId, THREAD_ROOT.id),
      ),
    )
    .leftJoin(
      agentRead,
      and(eq(agentRead.userId, userId), eq(agentRead.agentId, THREAD_ROOT.agentId)),
    )
    .where(
      and(
        isNull(THREAD_ROOT.threadRoot),
        eq(agentTable.kind, AGENT_KIND.MANAGER),
        agentVisibleTo(userId),
        workspaceId === undefined ? undefined : eq(agentTable.organizationId, workspaceId),
      ),
    )
    .groupBy(
      THREAD_ROOT.agentId,
      THREAD_ROOT.id,
      agentTable.id,
      threadRead.readThrough,
      threadRead.markedUnread,
      threadRead.remindAt,
      threadRead.remindThrough,
      threadRead.remindMessageId,
      agentRead.readThrough,
    )
    .having(
      and(IS_THREAD, memberIsIn(userId), before, unreadOnly ? threadUnreadFor(userId) : undefined),
    );
}

/** The Managers the member reaches, each of whose chats a thread they are in may stand in. */
const findReachedManagers = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .innerJoin(
          member,
          and(eq(member.organizationId, agentTable.organizationId), eq(member.userId, userId)),
        )
        .where(and(eq(agentTable.kind, AGENT_KIND.MANAGER), agentVisibleTo(userId))),
    ),
});

/** The ids of the Managers the member reaches, in no order. */
export function reachedManagerIds(userId: string): InboxStoreEffect<readonly string[]> {
  return Effect.map(findReachedManagers(userId), (rows) => rows.map((row) => row.id));
}

/** The member's unread threads, of one workspace's Managers where it names one, by their Manager and root. */
const findUnreadThreads = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, workspaceId: Schema.NullOr(Schema.String) }),
  Result: Schema.Struct({
    agentId: Schema.String,
    threadId: Schema.String,
    lastActiveAt: InstantColumnSchema,
  }),
  execute: ({ userId, workspaceId }) =>
    Database.use((db) =>
      db.select().from(
        threadsMemberIsIn(
          userId,
          {
            agentId: THREAD_ROOT.agentId,
            threadId: THREAD_ROOT.id,
            lastActiveAt: THREAD_LAST_ACTIVE.as("last_active_at"),
          },
          { workspaceId: workspaceId ?? undefined, unreadOnly: true },
        ).as("unread_thread"),
      ),
    ),
});

/**
 * Every Inbox item of the workspace, or of every workspace where it names
 * none, marked read for the member (`markInboxRead`), and every Manager
 * chat thread they are in there that was unread marked read on its own
 * through its newest reply, else its root (`markThreadRead`): how many of both were unread, and the transaction id
 * of the items' write, else of the last thread's. Note that their mark of
 * each whole chat (`agent_read`) and their reminders are left as they stand.
 */
export function markInboxAndThreadsRead(
  userId: string,
  workspaceId: string | undefined,
): InboxStoreEffect<{ readonly marked: number; readonly txid?: string }> {
  return Effect.gen(function* () {
    const items = yield* markInboxRead(userId, workspaceId);
    const threads = yield* findUnreadThreads({ userId, workspaceId: workspaceId ?? null });

    // Note that each thread is read through its newest reply, as each item is through its last change, so nothing written meanwhile is marked read unseen.
    const txids = yield* Effect.forEach(threads, ({ agentId, threadId, lastActiveAt }) =>
      markThreadRead(userId, { agentId, kind: THREAD_KIND.MANAGER_CHAT, threadId }, lastActiveAt),
    );

    const txid = items.txid ?? txids.findLast((id) => id !== undefined);
    const marked = items.marked + threads.length;

    return txid === undefined ? { marked } : { marked, txid };
  });
}
