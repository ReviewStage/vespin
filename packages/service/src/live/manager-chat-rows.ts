import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { chatColumns, chatColumnsOf, inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import { slackAgentThread } from "@repo/database/schemas/slack-installation";
import type { InboxAnswers } from "@repo/features/inbox-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_REACTION,
  MANAGER_CHAT_REACTION_NAMES,
  MANAGER_CHAT_THREAD_REPLIERS,
  type ManagerChatAttachment,
  type ManagerChatAuthor,
} from "@repo/features/manager-chat-live";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

const REACTION_ORDER = sql`array[${sql.join(
  Object.values(MANAGER_CHAT_REACTION).map((kind) => sql.raw(`'${kind}'`)),
  sql`, `,
)}]`;

const REACTION_LIST = {
  KINDS: "kind",
  COUNTS: "count",
  REACTED: "reacted",
  EMOJI: "emoji",
} as const;

function reactionListOf<Value>(
  userId: string,
  field: (typeof REACTION_LIST)[keyof typeof REACTION_LIST],
) {
  return sql<Value[]>`array(
    select ${sql.identifier(field)}
    from (
      select
        ${managerChatReaction.kind} as kind,
        count(*)::int as count,
        coalesce(bool_or(${managerChatReaction.reactorUserId} = ${userId}), false) as reacted,
        min(${managerChatReaction.emoji}) as emoji,
        min(${managerChatReaction.createdAt}) as given_at
      from ${managerChatReaction}
      where ${managerChatReaction.agentId} = ${chatColumns.agentId}
        and ${managerChatReaction.messageId} = ${chatColumns.id}
      group by ${managerChatReaction.kind}
    ) as given
    order by array_position(${REACTION_ORDER}, given.kind), given.given_at, given.kind
  )`;
}

const REACTOR_LIST = {
  KINDS: "kind",
  NAMES: "name",
  USER_IDS: "user_id",
} as const;

function reactorListOf(userId: string, field: (typeof REACTOR_LIST)[keyof typeof REACTOR_LIST]) {
  return sql<string[]>`array(
    select ${sql.identifier(field)}
    from (
      select
        ${managerChatReaction.kind} as kind,
        coalesce(${user.name}, ${agentTable.title}, '') as name,
        coalesce(${managerChatReaction.reactorUserId}, '') as user_id,
        row_number() over (
          partition by ${managerChatReaction.kind}
          order by ${managerChatReaction.createdAt}, ${managerChatReaction.reactorUserId} nulls first
        ) as place
      from ${managerChatReaction}
      left join ${user} on ${user.id} = ${managerChatReaction.reactorUserId}
      left join ${agentTable} on ${agentTable.id} = ${managerChatReaction.agentId}
        and ${managerChatReaction.reactorUserId} is null
      where ${managerChatReaction.agentId} = ${chatColumns.agentId}
        and ${managerChatReaction.messageId} = ${chatColumns.id}
        and ${managerChatReaction.reactorUserId} is distinct from ${userId}
    ) as giver
    where giver.place <= ${sql.raw(String(MANAGER_CHAT_REACTION_NAMES))}
    order by giver.kind, giver.place
  )`;
}

const PIN_OF_ROW = sql`${managerChatPin.agentId} = ${chatColumns.agentId}
  and ${managerChatPin.messageId} = ${chatColumns.id}`;

const PINNED_AT = sql<Date | null>`(
  select ${managerChatPin.pinnedAt} from ${managerChatPin} where ${PIN_OF_ROW}
)`;

const PINNED_BY_NAME = sql<string | null>`(
  select coalesce(${user.name}, ${agentTable.title})
  from ${managerChatPin}
  left join ${user} on ${user.id} = ${managerChatPin.pinnedByUserId}
  left join ${agentTable} on ${agentTable.id} = ${managerChatPin.agentId}
    and ${managerChatPin.pinnedByUserId} is null
    and ${managerChatPin.pinnedByKind} = ${MANAGER_CHAT_AUTHOR.AGENT}
  where ${PIN_OF_ROW}
)`;

interface SaidRow {
  readonly itemId: SQLWrapper;
  readonly clientKey: SQLWrapper;
  readonly answers: SQLWrapper;
}

export function settlesAsk(row: SaidRow): SQL<boolean> {
  return sql<boolean>`(${row.itemId} is not null and (${row.answers} is not null or exists (
    select 1 from ${inboxItem}
    where ${inboxItem.id} = ${row.itemId} and ${inboxItem.answerKey} = ${row.clientKey}
  )))`;
}

export const SLACK_MIRRORED = sql<boolean>`exists (
  select 1 from ${slackAgentThread}
  where ${slackAgentThread.agentId} = ${chatColumns.agentId}
    and ${slackAgentThread.chatRoot} = ${chatColumns.id}
)`;

export function managerChatMessageColumns(userId: string) {
  return {
    columns: {
      id: chatColumns.id,
      seq: sql<number>`(${chatColumns.seq})::float8`,
      clientKey: chatColumns.clientKey,
      authorKind: chatColumns.authorKind,
      authorUserId: chatColumns.authorUserId,
      authorName: chatColumns.authorName,
      text: chatColumns.text,
      attachments: sql<readonly ManagerChatAttachment[]>`${chatColumns.attachments}`,
      threadRoot: chatColumns.threadRoot,
      broadcast: chatColumns.broadcast,
      turnId: sql<string | null>`${chatColumns.turnId}`,
      lineId: sql<string | null>`${chatColumns.lineId}`,
      inboxMessageId: sql<string | null>`${chatColumns.inboxMessageId}`,
      answers: sql<InboxAnswers | null>`${inboxMessage.answers}`,
      reactionKinds: reactionListOf<string>(userId, REACTION_LIST.KINDS),
      reactionCounts: reactionListOf<number>(userId, REACTION_LIST.COUNTS),
      reactionsReacted: reactionListOf<boolean>(userId, REACTION_LIST.REACTED),
      reactionEmoji: reactionListOf<string>(userId, REACTION_LIST.EMOJI),
      reactorKinds: reactorListOf(userId, REACTOR_LIST.KINDS),
      reactorNames: reactorListOf(userId, REACTOR_LIST.NAMES),
      reactorUserIds: reactorListOf(userId, REACTOR_LIST.USER_IDS),
      pinnedByName: PINNED_BY_NAME,
    },
    instants: {
      createdAt: chatColumns.createdAt,
      editedAt: chatColumns.editedAt,
      pinnedAt: PINNED_AT,
    },
  } as const;
}

const REPLY_TABLE = alias(inboxMessage, "reply");

const reply = chatColumnsOf(REPLY_TABLE);

const SAID_REPLY = sql`not ${settlesAsk(REPLY_TABLE)}`;

const REPLIES = sql`${inboxMessage} as ${sql.identifier("reply")}`;

const REPLIER_LIST = {
  KINDS: "kind",
  USER_IDS: "user_id",
  NAMES: "name",
  FIRST_ATS: "first_at",
} as const;

function replierListOf<Value>(field: (typeof REPLIER_LIST)[keyof typeof REPLIER_LIST]) {
  return sql<Value[]>`array(
    select ${sql.identifier(field)}
    from (
      select
        min(${reply.authorKind}) as kind,
        min(${reply.authorUserId}) as user_id,
        (array_agg(${reply.authorName} order by ${reply.seq} desc))[1] as name,
        min(${reply.seq}) as first,
        floor(extract(epoch from (min(${reply.createdAt}) at time zone 'UTC')) * 1000)::float8 as first_at
      from ${REPLIES}
      where ${reply.agentId} = ${chatColumns.agentId}
        and ${reply.threadRoot} = ${chatColumns.id}
        and ${SAID_REPLY}
      group by case
        when ${reply.authorKind} = ${MANAGER_CHAT_AUTHOR.AGENT} then ''
        else coalesce(${reply.authorUserId}, ${reply.authorName})
      end
      order by first
      limit ${sql.raw(String(MANAGER_CHAT_THREAD_REPLIERS))}
    ) as replier
    order by replier.first
  )`;
}

export function managerChatThreadColumns(summarized: boolean) {
  if (!summarized) {
    return {
      columns: {
        replyCount: sql<number | null>`null::int`,
        replierKinds: sql<ManagerChatAuthor[] | null>`null::text[]`,
        replierUserIds: sql<(string | null)[] | null>`null::text[]`,
        replierNames: sql<string[] | null>`null::text[]`,
        replierFirstAts: sql<number[] | null>`null::float8[]`,
        askedReplyIds: sql<string[] | null>`null::text[]`,
      },
      instants: { lastReplyAt: sql<Date | null>`null::timestamptz` },
    } as const;
  }

  return {
    columns: {
      replyCount: sql<number | null>`(
        select count(*)::int from ${REPLIES}
        where ${reply.agentId} = ${chatColumns.agentId}
          and ${reply.threadRoot} = ${chatColumns.id}
          and ${SAID_REPLY}
      )`,
      replierKinds: replierListOf<ManagerChatAuthor>(REPLIER_LIST.KINDS),
      replierUserIds: replierListOf<string | null>(REPLIER_LIST.USER_IDS),
      replierNames: replierListOf<string>(REPLIER_LIST.NAMES),
      replierFirstAts: replierListOf<number>(REPLIER_LIST.FIRST_ATS),
      askedReplyIds: sql<string[]>`array(
        select ${reply.id} from ${REPLIES}
        where ${reply.agentId} = ${chatColumns.agentId}
          and ${reply.threadRoot} = ${chatColumns.id}
          and exists (
            select 1 from ${inboxItem}
            where ${inboxItem.agentId} = ${reply.agentId} and ${inboxItem.key} = ${reply.id}
          )
        order by ${reply.seq}
      )`,
    },
    instants: {
      lastReplyAt: sql<Date | null>`(
        select max(${reply.createdAt}) from ${REPLIES}
        where ${reply.agentId} = ${chatColumns.agentId}
          and ${reply.threadRoot} = ${chatColumns.id}
          and ${SAID_REPLY}
      )`,
    },
  } as const;
}
