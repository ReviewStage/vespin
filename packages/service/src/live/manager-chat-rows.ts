import { messageAttachments } from "@repo/database/models/message-attachments";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import {
  chatColumns,
  inboxMessage,
  SHOWN_AUTHOR_USER_ID,
  SLACK_AUTHOR_NAME,
} from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import { messageAttachment } from "@repo/database/schemas/message-attachment";
import {
  slackAgentThread,
  slackChatMessage,
  slackInstallation,
} from "@repo/database/schemas/slack-installation";
import { messages } from "@repo/database/schemas/storage";
import { INBOX_MESSAGE_AUTHOR, type InboxAnswers } from "@repo/features/inbox-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_REACTION,
  MANAGER_CHAT_REACTION_NAMES,
  MANAGER_CHAT_THREAD_REPLIERS,
  type ManagerChatAuthor,
  type SlackUnsent,
} from "@repo/features/manager-chat-live";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

const REACTION_ORDER = sql`array[${sql.join(
  Object.values(MANAGER_CHAT_REACTION).map((kind) => sql.raw(`'${kind}'`)),
  sql`, `,
)}]`;

const REACTION_OF_ROW = sql`(${managerChatReaction.inboxMessageId} = ${inboxMessage.id}
  or (${managerChatReaction.agentId} = ${chatColumns.agentId}
    and ${managerChatReaction.messageId} = ${chatColumns.id}))`;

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
      where ${REACTION_OF_ROW}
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
      where ${REACTION_OF_ROW}
        and ${managerChatReaction.reactorUserId} is distinct from ${userId}
    ) as giver
    where giver.place <= ${sql.raw(String(MANAGER_CHAT_REACTION_NAMES))}
    order by giver.kind, giver.place
  )`;
}

const PIN_OF_ROW = sql`(${managerChatPin.inboxMessageId} = ${inboxMessage.id}
  or (${managerChatPin.agentId} = ${chatColumns.agentId}
    and ${managerChatPin.messageId} = ${chatColumns.id}))`;

const PINNED_AT = sql<Date | null>`(
  select ${managerChatPin.pinnedAt} from ${managerChatPin} where ${PIN_OF_ROW}
)`;

const PINNED_BY_ID = sql<string | null>`(
  select ${managerChatPin.pinnedByUserId} from ${managerChatPin} where ${PIN_OF_ROW}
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
  readonly id: SQLWrapper;
  readonly itemId: SQLWrapper;
  readonly clientKey: SQLWrapper;
  readonly author: SQLWrapper;
  readonly text: SQLWrapper;
  readonly answers: SQLWrapper;
  readonly ask: SQLWrapper;
  readonly chatId: SQLWrapper;
}

function keyedAnswer(row: SaidRow): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from ${inboxItem}
    where ${inboxItem.id} = ${row.itemId} and ${inboxItem.answerKey} = ${row.clientKey}
  )`;
}

export function wordlessNote(row: SaidRow): SQL<boolean> {
  return sql<boolean>`(${row.itemId} is not null and ${row.author} = ${INBOX_MESSAGE_AUTHOR.MEMBER}
    and ${row.answers} is null and ${row.text} = ''
    and not exists (select 1 from ${messageAttachment} where ${messageAttachment.inboxMessageId} = ${row.id})
    and not exists (select 1 from ${attachment} where ${attachment.inboxMessageId} = ${row.id}))`;
}

function withdrawNote(row: SaidRow): SQL<boolean> {
  return sql<boolean>`(${row.itemId} is not null and ${row.author} = ${INBOX_MESSAGE_AUTHOR.AGENT}
    and ${row.ask} is null and ${row.answers} is null and ${row.chatId} is not null)`;
}

export function settlesAsk(row: SaidRow): SQL<boolean> {
  return sql<boolean>`(${row.itemId} is not null and (${row.answers} is not null or ${keyedAnswer(row)} or ${wordlessNote(row)} or ${withdrawNote(row)}))`;
}

export function messageShown(row: SaidRow): SQL<boolean> {
  return sql<boolean>`(not ${wordlessNote(row)} or ${keyedAnswer(row)})`;
}

const SLACK_MIRRORED = sql<boolean>`exists (
  select 1 from ${slackAgentThread}
  where ${slackAgentThread.agentId} = ${chatColumns.agentId}
    and ${slackAgentThread.chatRoot} = ${chatColumns.id}
)`;

function slackPermalink(place: {
  readonly organizationId: SQLWrapper;
  readonly channelId: SQLWrapper;
  readonly ts: SQLWrapper;
}): SQL<string | null> {
  return sql<string | null>`(
    select ${slackInstallation.teamUrl} || 'archives/' || ${place.channelId} || '/p' || replace(${place.ts}, '.', '')
    from ${slackInstallation}
    where ${slackInstallation.organizationId} = ${place.organizationId}
  )`;
}

const SLACK_THREAD_URL = sql<string | null>`(
  select ${slackPermalink({
    organizationId: slackAgentThread.organizationId,
    channelId: slackAgentThread.channelId,
    ts: slackAgentThread.threadTs,
  })}
  from ${slackAgentThread}
  where ${slackAgentThread.agentId} = ${chatColumns.agentId}
    and ${slackAgentThread.chatRoot} = ${chatColumns.id}
  limit 1
)`;

const SLACK_WRITTEN = sql<boolean>`(${chatColumns.threadRoot} is not null and exists (
  select 1 from ${messages}
  where ${messages.id} = ${chatColumns.lineId}
    and ${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.SLACK}
))`;

const SLACK_POSTED_URL = sql<string | null>`(
  select ${slackPermalink(slackChatMessage)}
    || coalesce((
      select '?thread_ts=' || ${slackAgentThread.threadTs} || '&cid=' || ${slackAgentThread.channelId}
      from ${slackAgentThread}
      where ${slackAgentThread.agentId} = ${chatColumns.agentId}
        and ${slackAgentThread.chatRoot} = ${chatColumns.threadRoot}
        and ${slackAgentThread.channelId} = ${slackChatMessage.channelId}
      limit 1
    ), '')
  from ${slackChatMessage}
  where ${slackChatMessage.agentId} = ${chatColumns.agentId}
    and ${slackChatMessage.chatId} = ${chatColumns.id}
)`;

const SLACK_WRITTEN_URL = sql<string | null>`(
  select ${messages.metadata} ->> 'url' from ${messages}
  where ${chatColumns.threadRoot} is not null
    and ${messages.id} = ${chatColumns.lineId}
    and ${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.SLACK}
)`;

const SLACK_MESSAGE_URL = sql<string | null>`coalesce(${SLACK_POSTED_URL}, ${SLACK_WRITTEN_URL})`;

const SLACK_AUTHOR_PICTURE = sql<string | null>`case
  when ${inboxMessage.slackAuthor} is not null then coalesce(${inboxMessage.slackAuthor} ->> 'picture', '')
  else (
    select coalesce(${messages.metadata} ->> 'by_avatar', '') from ${messages}
    where ${chatColumns.authorUserId} is null
      and ${messages.metadata} ->> 'by' is not null
      and ${messages.id} = ${chatColumns.lineId}
      and ${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.SLACK}
  )
end`;

export const SLACK_THREAD_COLUMNS = {
  slackMirrored: SLACK_MIRRORED,
  slackThreadUrl: SLACK_THREAD_URL,
  slackWritten: SLACK_WRITTEN,
  slackMessageUrl: SLACK_MESSAGE_URL,
  slackAuthorPicture: SLACK_AUTHOR_PICTURE,
  slackUnsent: sql<SlackUnsent | null>`${inboxMessage.slackUnsent}`,
};

export function managerChatMessageColumns(userId: string) {
  return {
    columns: {
      id: chatColumns.id,
      seq: sql<number>`(${chatColumns.seq})::float8`,
      clientKey: chatColumns.clientKey,
      authorKind: chatColumns.authorKind,
      authorUserId: SHOWN_AUTHOR_USER_ID,
      authorName: sql<string>`coalesce(${SLACK_AUTHOR_NAME}, ${chatColumns.authorName})`,
      viaClientId: chatColumns.viaClientId,
      viaName: chatColumns.viaName,
      text: chatColumns.text,
      attachments: messageAttachments(inboxMessage.id),
      threadRoot: chatColumns.threadRoot,
      broadcast: chatColumns.broadcast,
      intent: chatColumns.intent,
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
      pinnedById: PINNED_BY_ID,
    },
    instants: {
      createdAt: chatColumns.createdAt,
      editedAt: chatColumns.editedAt,
      pinnedAt: PINNED_AT,
    },
  } as const;
}

const REPLIER = sql.raw("replier");

const REPLIERS = sql`jsonb_array_elements(coalesce(${inboxMessage.threadSummary} -> 'repliers', '[]'::jsonb)) with ordinality as ${REPLIER}(value, place)`;

export function replierNameOf(replier: SQL): SQL<string> {
  return sql<string>`coalesce(
    (select ${user.name} from ${user} where ${user.id} = ${replier} ->> 'userId'),
    case when ${replier} ->> 'kind' = ${MANAGER_CHAT_AUTHOR.AGENT}
      then (select ${agentTable.title} from ${agentTable} where ${agentTable.id} = ${inboxMessage.agentId}) end,
    ${replier} ->> 'name',
    ''
  )`;
}

const replierLine = alias(inboxMessage, "replier_line");

export function replierPictureOf(replier: SQL): SQL<string | null> {
  return sql<
    string | null
  >`case when ${replier} ->> 'kind' = ${MANAGER_CHAT_AUTHOR.PERSON} and ${replier} ->> 'userId' is null then (
    select nullif(coalesce(
      ${replierLine.slackAuthor} ->> 'picture',
      (select ${messages.metadata} ->> 'by_avatar' from ${messages}
        where ${messages.id} = ${replierLine.lineId}
          and ${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.SLACK})
    ), '')
    from ${inboxMessage} as ${replierLine}
    where ${replierLine.agentId} = ${inboxMessage.agentId}
      and ${replierLine.threadRoot} = ${inboxMessage.chatId}
      and ${replierLine.author} = ${INBOX_MESSAGE_AUTHOR.MEMBER}
      and ${replierLine.userId} is null
      and ${replierLine.authorName} = ${replier} ->> 'name'
    order by ${replierLine.seq} desc
    limit 1
  ) end`;
}

function replierListOf<Value>(field: SQL) {
  return sql<Value[]>`array(
    select ${field} from ${REPLIERS}
    where ${REPLIER}.place <= ${sql.raw(String(MANAGER_CHAT_THREAD_REPLIERS))}
    order by ${REPLIER}.place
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
        replierPictures: sql<(string | null)[] | null>`null::text[]`,
        askedReplyIds: sql<string[] | null>`null::text[]`,
      },
      instants: { lastReplyAt: sql<Date | null>`null::timestamptz` },
    } as const;
  }

  return {
    columns: {
      replyCount: sql<number | null>`coalesce((${inboxMessage.threadSummary} ->> 'count')::int, 0)`,
      replierKinds: replierListOf<ManagerChatAuthor>(sql`${REPLIER}.value ->> 'kind'`),
      replierUserIds: replierListOf<string | null>(sql`${REPLIER}.value ->> 'userId'`),
      replierNames: replierListOf<string>(replierNameOf(sql`${REPLIER}.value`)),
      replierFirstAts: replierListOf<number>(sql`(${REPLIER}.value ->> 'firstAt')::float8`),
      replierPictures: replierListOf<string | null>(replierPictureOf(sql`${REPLIER}.value`)),
      askedReplyIds: sql<string[]>`array(
        select asked.id
        from jsonb_array_elements_text(coalesce(${inboxMessage.threadSummary} -> 'asked', '[]'::jsonb)) with ordinality as asked(id, place)
        order by asked.place
      )`,
    },
    instants: {
      lastReplyAt: sql<Date | null>`(${inboxMessage.threadSummary} ->> 'lastAt')::timestamptz`,
    },
  } as const;
}
