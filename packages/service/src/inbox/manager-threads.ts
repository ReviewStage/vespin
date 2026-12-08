import { Database, queryBuilder } from "@repo/database/core/query";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { markThreadRead } from "@repo/database/models/thread-reads";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { threadRead } from "@repo/database/schemas/thread-read";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, eq, exists, isNull, or, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { alias, type SelectedFields } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  laterReminderOf,
  type ReminderColumns,
  type ThreadMessages,
} from "../later/later-reminders.js";
import { outerJoined } from "../live/live-read-binding.js";
import { settlesAsk } from "../live/manager-chat-rows.js";
import { askedOrAnsweredBy, type InboxStoreEffect, markInboxRead } from "./inbox-store.js";

const THREAD_ROOT_TABLE = alias(inboxMessage, "thread_root_message");

export const THREAD_ROOT = chatColumnsOf(THREAD_ROOT_TABLE);

export const THREAD_ROOT_MESSAGE_ID = THREAD_ROOT_TABLE.id;

const THREAD_REPLY_TABLE = alias(inboxMessage, "thread_reply");

const THREAD_REPLY = chatColumnsOf(THREAD_REPLY_TABLE);

export const THREAD_LATEST_SEQ = sql<number>`(coalesce(max(${THREAD_REPLY.seq}), ${THREAD_ROOT.seq}))::float8`;

export const THREAD_LAST_ACTIVE = sql<Date>`coalesce(max(${THREAD_REPLY.createdAt}), ${THREAD_ROOT.createdAt})`;

const PINNED_MESSAGE_TABLE = alias(inboxMessage, "pinned_message");

const PINNED_MESSAGE = chatColumnsOf(PINNED_MESSAGE_TABLE);

const READ_THROUGH = outerJoined(threadRead.readThrough);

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

function askOf(userId: string, messageId: SQLWrapper): SQL {
  return askKeyedBy(messageId, askedOrAnsweredBy(userId));
}

const IS_THREAD = sql`(count(${THREAD_REPLY.seq}) > 0 or ${askKeyedBy(THREAD_ROOT.id)})`;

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

export function threadUnreadFor(userId: string): SQL<boolean> {
  const past = sql`coalesce(${READ_THROUGH}, '-infinity'::timestamptz)`;

  return sql<boolean>`(
    coalesce(${threadRead.markedUnread}, false)
    or coalesce(bool_or(${THREAD_REPLY.createdAt} > ${past} and ${THREAD_REPLY.authorUserId} is distinct from ${userId}), false)
  )`;
}

export function threadMentionsUnreadFor(userId: string): SQL<boolean> {
  const past = sql`coalesce(${READ_THROUGH}, '-infinity'::timestamptz)`;
  const mention = `/person/${userId})`;

  return sql<boolean>`coalesce(bool_or(${THREAD_REPLY.createdAt} > ${past} and ${THREAD_REPLY.authorUserId} is distinct from ${userId} and strpos(${THREAD_REPLY.text}, ${mention}) > 0), false)`;
}

const OF_THREAD: ThreadMessages = (message) =>
  and(
    eq(message.agentId, THREAD_ROOT.agentId),
    or(eq(message.chatId, THREAD_ROOT.id), eq(message.threadRoot, THREAD_ROOT.id)),
  );

export function threadReminderFor(userId: string): ReminderColumns {
  return laterReminderOf(userId, OF_THREAD);
}

export const THREAD_COLUMNS = {
  root: THREAD_ROOT,
  reply: THREAD_REPLY,
  readThrough: READ_THROUGH,
} as const;

export interface ThreadsNarrowed {
  readonly workspaceId?: string | undefined;
  readonly before?: SQL | undefined;
  readonly unreadOnly?: boolean;
}

function threadsReadBy(userId: string, selection: SelectedFields, narrowed: SQL | undefined) {
  return queryBuilder
    .select(selection)
    .from(THREAD_ROOT_TABLE)
    .leftJoin(
      THREAD_REPLY_TABLE,
      and(
        eq(THREAD_REPLY.agentId, THREAD_ROOT.agentId),
        eq(THREAD_REPLY.threadRoot, THREAD_ROOT.id),
        sql`not ${settlesAsk(THREAD_REPLY_TABLE)}`,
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
    .where(
      and(
        isNull(THREAD_ROOT.threadRoot),
        eq(agentTable.kind, AGENT_KIND.MANAGER),
        agentVisibleTo(userId),
        narrowed,
      ),
    )
    .groupBy(
      THREAD_ROOT_TABLE.id,
      THREAD_ROOT.agentId,
      THREAD_ROOT.id,
      agentTable.id,
      threadRead.readThrough,
      threadRead.markedUnread,
      threadRead.doneThrough,
    );
}

export function threadsMemberIsIn(
  userId: string,
  selection: SelectedFields,
  { workspaceId, before, unreadOnly = false }: ThreadsNarrowed = {},
) {
  return threadsReadBy(
    userId,
    selection,
    workspaceId === undefined ? undefined : eq(agentTable.organizationId, workspaceId),
  ).having(
    and(IS_THREAD, memberIsIn(userId), before, unreadOnly ? threadUnreadFor(userId) : undefined),
  );
}

function pinsOfThread(selection: SelectedFields) {
  return queryBuilder
    .select(selection)
    .from(managerChatPin)
    .innerJoin(
      PINNED_MESSAGE_TABLE,
      and(
        eq(PINNED_MESSAGE.agentId, managerChatPin.agentId),
        eq(PINNED_MESSAGE.id, managerChatPin.messageId),
      ),
    )
    .where(
      and(
        eq(managerChatPin.agentId, THREAD_ROOT.agentId),
        sql`coalesce(${PINNED_MESSAGE.threadRoot}, ${PINNED_MESSAGE.id}) = ${THREAD_ROOT.id}`,
      ),
    );
}

export const THREAD_PINNED_AT = sql<Date>`(${pinsOfThread({ pinnedAt: sql`max(${managerChatPin.pinnedAt})` })})`;

export function threadsPinnedOn(
  userId: string,
  agentId: string,
  selection: SelectedFields,
  narrowed?: SQL,
) {
  return threadsReadBy(
    userId,
    selection,
    and(eq(THREAD_ROOT.agentId, agentId), exists(pinsOfThread({ one: sql`1` })), narrowed),
  );
}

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
            agentId: THREAD_ROOT.agentId.as("agent_id"),
            threadId: THREAD_ROOT.id.as("thread_id"),
            lastActiveAt: THREAD_LAST_ACTIVE.as("last_active_at"),
          },
          { workspaceId: workspaceId ?? undefined, unreadOnly: true },
        ).as("unread_thread"),
      ),
    ),
});

export function markInboxAndThreadsRead(
  userId: string,
  workspaceId: string | undefined,
): InboxStoreEffect<{ readonly marked: number; readonly txid?: string }> {
  return Effect.gen(function* () {
    const items = yield* markInboxRead(userId, workspaceId);
    const threads = yield* findUnreadThreads({ userId, workspaceId: workspaceId ?? null });

    const txids = yield* Effect.forEach(threads, ({ agentId, threadId, lastActiveAt }) =>
      markThreadRead(userId, { agentId, kind: THREAD_KIND.MANAGER_CHAT, threadId }, lastActiveAt),
    );

    const txid = items.txid ?? txids.findLast((id) => id !== undefined);
    const marked = items.marked + threads.length;

    return txid === undefined ? { marked } : { marked, txid };
  });
}
