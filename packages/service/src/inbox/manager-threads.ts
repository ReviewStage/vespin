import { Database, queryBuilder } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { markTargetRead } from "@repo/database/models/read-state";
import { threadMark, threadMarkIs } from "@repo/database/models/thread-reads";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_INTENT } from "@repo/features/manager-chat-live";
import {
  and,
  eq,
  exists,
  getTableName,
  isNotNull,
  isNull,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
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
import {
  askedOrAnsweredBy,
  type InboxStoreEffect,
  markInboxRead,
  markUnreadAsksRead,
  waitingOnReader,
} from "./inbox-store.js";

const THREAD_ROOT_TABLE = alias(inboxMessage, "thread_root_message");

export const THREAD_ROOT = chatColumnsOf(THREAD_ROOT_TABLE);

export const THREAD_ROOT_MESSAGE_ID = THREAD_ROOT_TABLE.id;

const THREAD_REPLY_TABLE = alias(inboxMessage, "thread_reply");

const THREAD_REPLY = chatColumnsOf(THREAD_REPLY_TABLE);

const THREAD_REPLIES = "thread_replies";

const REPLIES_FIELD = {
  COUNT: "reply_count",
  LATEST_SEQ: "latest_seq",
  LAST_ACTIVE: "last_active_at",
  MEMBER_IN: "member_in",
  UNREAD: "unread",
  MENTIONED_AT: "mentioned_at",
  ASKS_READER: "asks_reader",
} as const;

type RepliesField = (typeof REPLIES_FIELD)[keyof typeof REPLIES_FIELD];

function repliesField(field: RepliesField): SQL {
  return sql`${sql.identifier(THREAD_REPLIES)}.${sql.identifier(field)}`;
}

export const THREAD_LATEST_SEQ = sql<number>`(coalesce(${repliesField(REPLIES_FIELD.LATEST_SEQ)}, ${THREAD_ROOT.seq}))::float8`;

export const THREAD_LAST_ACTIVE = sql<Date>`coalesce(${repliesField(REPLIES_FIELD.LAST_ACTIVE)}, ${THREAD_ROOT.createdAt})`;

export const THREAD_REPLY_COUNT = sql<number>`(coalesce(${repliesField(REPLIES_FIELD.COUNT)}, 0))::int`;

const PINNED_MESSAGE_TABLE = alias(inboxMessage, "pinned_message");

const PINNED_MESSAGE = chatColumnsOf(PINNED_MESSAGE_TABLE);

export const THREAD_READ_THROUGH = outerJoined(threadMark.readThrough);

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

function openAskOn(userId: string, messageId: SQLWrapper): SQL {
  return askKeyedBy(messageId, waitingOnReader(userId));
}

const CLOSED_BY_AGENT = and(
  eq(inboxItem.status, INBOX_STATUS.CLOSED),
  isNull(inboxItem.closedBy),
  isNotNull(inboxItem.closedReason),
);

const IS_THREAD = sql`(coalesce(${repliesField(REPLIES_FIELD.COUNT)}, 0) > 0 or ${askKeyedBy(THREAD_ROOT.id)})`;

function replyAskIs(where: SQL | undefined): SQL {
  return sql`coalesce(${inboxItem.id} is not null and (${where}), false)`;
}

function mentionOf(userId: string): string {
  return `/person/${userId})`;
}

function repliesOf(userId: string) {
  const mention = mentionOf(userId);
  const past = sql`coalesce(${THREAD_READ_THROUGH}, '-infinity'::timestamptz)`;
  const fromOthers = sql`${THREAD_REPLY.createdAt} > ${past} and ${THREAD_REPLY.authorUserId} is distinct from ${userId} and not ${replyAskIs(CLOSED_BY_AGENT)}`;
  const mentioned = sql`strpos(${THREAD_REPLY.text}, ${mention}) > 0`;
  const speaksUp = sql`(${THREAD_REPLY.intent} is distinct from ${MANAGER_CHAT_INTENT.QUIET} or ${mentioned})`;
  const lastMention = sql`max(${THREAD_REPLY.createdAt}) filter (where ${fromOthers} and ${mentioned})`;
  const lastReplied = sql`max(${THREAD_REPLY.createdAt}) filter (where ${THREAD_REPLY.authorUserId} = ${userId})`;

  const replyItem = queryBuilder
    .select()
    .from(inboxItem)
    .where(and(eq(inboxItem.agentId, THREAD_REPLY.agentId), eq(inboxItem.key, THREAD_REPLY.id)))
    .limit(1)
    .as(getTableName(inboxItem));

  return queryBuilder
    .select({
      count: sql<number>`count(${THREAD_REPLY.seq})`.as(REPLIES_FIELD.COUNT),
      latestSeq: sql<number>`max(${THREAD_REPLY.seq})`.as(REPLIES_FIELD.LATEST_SEQ),
      lastActive: sql<Date>`max(${THREAD_REPLY.createdAt})`.as(REPLIES_FIELD.LAST_ACTIVE),
      memberIn: sql<boolean>`bool_or(
        ${THREAD_REPLY.authorUserId} = ${userId}
        or ${mentioned}
        or ${replyAskIs(askedOrAnsweredBy(userId))}
      )`.as(REPLIES_FIELD.MEMBER_IN),
      unread: sql<boolean>`bool_or(${fromOthers} and ${speaksUp})`.as(REPLIES_FIELD.UNREAD),
      mentionedAt:
        sql<Date | null>`case when ${lastMention} > coalesce(${lastReplied}, '-infinity'::timestamptz) then ${lastMention} end`.as(
          REPLIES_FIELD.MENTIONED_AT,
        ),
      asksReader: sql<boolean>`bool_or(${replyAskIs(waitingOnReader(userId))})`.as(
        REPLIES_FIELD.ASKS_READER,
      ),
    })
    .from(THREAD_REPLY_TABLE)
    .leftJoinLateral(replyItem, sql`true`)
    .where(
      and(
        eq(THREAD_REPLY.agentId, THREAD_ROOT.agentId),
        eq(THREAD_REPLY.threadRoot, THREAD_ROOT.id),
        sql`not ${settlesAsk(THREAD_REPLY_TABLE)}`,
      ),
    )
    .as(THREAD_REPLIES);
}

function memberIsIn(userId: string): SQL {
  return sql`(
    ${THREAD_ROOT.authorUserId} = ${userId}
    or strpos(${THREAD_ROOT.text}, ${mentionOf(userId)}) > 0
    or ${askOf(userId, THREAD_ROOT.id)}
    or ${repliesField(REPLIES_FIELD.MEMBER_IN)}
  )`;
}

export const THREAD_UNREAD = sql<boolean>`(
  coalesce(${threadMark.markedUnread}, false)
  or coalesce(${repliesField(REPLIES_FIELD.UNREAD)}, false)
)`;

export function threadAsksReader(userId: string): SQL<boolean> {
  return sql<boolean>`(coalesce(${repliesField(REPLIES_FIELD.ASKS_READER)}, false) or ${openAskOn(userId, THREAD_ROOT.id)})`;
}

const OF_THREAD: ThreadMessages = (message) =>
  and(
    eq(message.agentId, THREAD_ROOT.agentId),
    or(eq(message.chatId, THREAD_ROOT.id), eq(message.threadRoot, THREAD_ROOT.id)),
  );

export function threadMentionsUnread(userId: string): SQL<boolean> {
  const mentionedAt = repliesField(REPLIES_FIELD.MENTIONED_AT);

  const answeredSince = queryBuilder
    .select({ one: sql`1` })
    .from(inboxMessage)
    .innerJoin(
      inboxItem,
      and(eq(inboxItem.agentId, inboxMessage.agentId), eq(inboxItem.key, inboxMessage.chatId)),
    )
    .where(
      and(
        OF_THREAD(inboxMessage),
        eq(inboxItem.answeredBy, userId),
        sql`${inboxItem.settledAt} >= ${mentionedAt}`,
      ),
    );

  return sql<boolean>`case when ${mentionedAt} is null then false else not ${exists(answeredSince)} end`;
}

export function threadReminderFor(userId: string): ReminderColumns {
  return laterReminderOf(userId, OF_THREAD);
}

export interface ThreadsNarrowed {
  readonly workspaceId?: string | undefined;
  readonly before?: SQL | undefined;
  readonly unreadOnly?: boolean;
}

function threadsReadBy(userId: string, selection: SelectedFields, narrowed: SQL | undefined) {
  return queryBuilder
    .select(selection)
    .from(THREAD_ROOT_TABLE)
    .innerJoin(agentTable, eq(agentTable.id, THREAD_ROOT.agentId))
    .leftJoin(
      threadMark,
      threadMarkIs(threadMark, {
        userId,
        agentId: THREAD_ROOT.agentId,
        threadId: THREAD_ROOT.id,
      }),
    )
    .leftJoinLateral(repliesOf(userId), sql`true`)
    .where(
      and(
        isNull(THREAD_ROOT.threadRoot),
        eq(agentTable.kind, AGENT_KIND.MANAGER),
        agentVisibleTo(userId),
        narrowed,
      ),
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
    and(
      workspaceId === undefined ? undefined : eq(agentTable.organizationId, workspaceId),
      IS_THREAD,
      memberIsIn(userId),
      before,
      unreadOnly ? THREAD_UNREAD : undefined,
    ),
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

export const THREAD_PINNED = sql<boolean>`${exists(pinsOfThread({ one: sql`1` }))}`;

export function threadsPinnedOn(
  userId: string,
  agentId: string,
  selection: SelectedFields,
  narrowed?: SQL,
) {
  return threadsReadBy(
    userId,
    selection,
    and(eq(THREAD_ROOT.agentId, agentId), THREAD_PINNED, narrowed),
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
  db: MemberDatabase,
  workspaceId: string | undefined,
): InboxStoreEffect<{ readonly marked: number; readonly txid?: string }> {
  return Effect.gen(function* () {
    const items = yield* markInboxRead(db, workspaceId);

    const threads = yield* findUnreadThreads({
      userId: db.userId,
      workspaceId: workspaceId ?? null,
    });

    const txids = yield* Effect.forEach(threads, ({ agentId, threadId, lastActiveAt }) =>
      Effect.map(
        markTargetRead(
          db,
          { kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD, agentId, threadId },
          lastActiveAt,
        ),
        ({ txid }) => txid,
      ),
    );

    const asked = yield* markUnreadAsksRead(db, workspaceId);
    const txid = items.txid ?? asked[0]?.txid ?? txids.findLast((id) => id !== undefined);
    const marked = items.marked + threads.length + asked.length;

    return txid === undefined ? { marked } : { marked, txid };
  });
}
