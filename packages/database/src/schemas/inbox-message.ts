import {
  INBOX_MESSAGE_AUTHOR,
  type InboxAnswers,
  type InboxMessageAuthor,
  type InboxReadAsk,
  type InboxSlackAuthor,
} from "@repo/features/inbox-wire";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAttachment,
  type ManagerChatAuthor,
  type ManagerChatIntent,
  type SlackUnsent,
} from "@repo/features/manager-chat-live";
import { SENDER_NAME } from "@repo/features/transcript-window";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { type SQL, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { searchDocument, trigramIndexed } from "../search-expressions.js";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { oauthClient, user } from "./auth.js";
import { inboxItem } from "./inbox.js";
import { messages, turns } from "./storage.js";

export interface InboxThreadReplier {
  readonly kind: ManagerChatAuthor;
  readonly userId: string | null;
  readonly name: string | null;
  readonly firstAt: number;
}

export interface InboxThreadSummary {
  readonly count: number;
  readonly lastAt: string | null;
  readonly repliers: readonly InboxThreadReplier[];
  readonly asked: readonly string[];
}

export const inboxMessage = pgTable(
  "inbox_message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id").references(() => inboxItem.id, { onDelete: "cascade" }),
    author: text("author").$type<InboxMessageAuthor>().notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    viaClientId: text("via_client_id"),
    text: text("text").notNull(),
    itemText: text("item_text"),
    ask: jsonb("ask").$type<InboxReadAsk>(),
    answers: jsonb("answers").$type<InboxAnswers>(),
    addresseeId: text("addressee_id").references(() => user.id, { onDelete: "set null" }),
    clientKey: text("client_key"),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    chatId: text("chat_id"),
    seq: bigint("seq", { mode: "number" }).generatedByDefaultAsIdentity().notNull(),
    authorName: text("author_name"),
    slackAuthor: jsonb("slack_author").$type<InboxSlackAuthor>(),
    attachments: jsonb("attachments")
      .$type<readonly ManagerChatAttachment[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    threadRoot: text("thread_root"),
    broadcast: boolean("broadcast").notNull().default(false),
    intent: text("intent").$type<ManagerChatIntent>(),
    threadSummary: jsonb("thread_summary").$type<InboxThreadSummary>(),
    turnId: uuid("turn_id").references(() => turns.id, { onDelete: "set null" }),
    lineId: uuid("line_id"),
    createdAt: timestamptz("created_at").notNull(),
    editedAt: timestamptz("edited_at"),
    growing: boolean("growing").notNull().default(false),
    suggestion: text("suggestion"),
    slackUnsent: text("slack_unsent").$type<SlackUnsent>(),
  },
  (table) => [
    index("inbox_message_item_created").on(table.itemId, table.createdAt),
    uniqueIndex("inbox_message_client_key")
      .on(table.itemId, table.clientKey)
      .where(sql`${table.clientKey} is not null`),
    unique("inbox_message_chat").on(table.agentId, table.chatId),
    foreignKey({
      name: "inbox_message_thread_root",
      columns: [table.agentId, table.threadRoot],
      foreignColumns: [table.agentId, table.chatId],
    }).onDelete("cascade"),
    uniqueIndex("inbox_message_chat_client_key")
      .on(table.agentId, table.clientKey)
      .where(sql`${table.itemId} is null`),
    index("inbox_message_agent_seq")
      .on(table.agentId, table.seq)
      .where(sql`${table.agentId} is not null`),
    index("inbox_message_thread_seq")
      .on(table.agentId, table.threadRoot, table.seq)
      .where(sql`${table.threadRoot} is not null`),
    index("inbox_message_turn").on(table.turnId).where(sql`${table.turnId} is not null`),
    index("inbox_message_search").using("gin", searchDocument(table.text)),
    index("inbox_message_search_trigram").using("gin", trigramIndexed(table.text)),
    check(
      "inbox_message_place",
      sql`(${table.agentId} is null) = (${table.chatId} is null) and (${table.itemId} is not null or ${table.chatId} is not null) and (${table.chatId} is null or ${table.authorName} is not null)`,
    ),
    check(
      "inbox_message_thread",
      sql`(${table.threadRoot} is null or (${table.chatId} is not null and ${table.threadRoot} <> ${table.chatId})) and (${table.broadcast} = false or ${table.threadRoot} is not null)`,
    ),
  ],
);

type InboxMessageColumns = (typeof inboxMessage)["_"]["columns"];

type InboxMessageTable = { readonly [Key in keyof InboxMessageColumns]: AnyPgColumn };

export function slackAuthorNameOf(table: InboxMessageTable): SQL<string | null> {
  return sql<string | null>`coalesce(
    ${table.slackAuthor} ->> 'name',
    case when ${table.userId} is null then (
      select ${messages.metadata} ->> 'by' from ${messages}
      where ${messages.id} = ${table.lineId}
        and ${messages.metadata} ->> 'channel' = ${literal(MESSAGE_CHANNEL.SLACK)}
    ) end
  )`;
}

export function authorNameOf(table: InboxMessageTable): SQL<string | null> {
  return sql<
    string | null
  >`case ${table.author} when ${literal(INBOX_MESSAGE_AUTHOR.MEMBER)} then coalesce(
    ${slackAuthorNameOf(table)},
    (select ${user.name} from ${user} where ${user.id} = ${table.userId}),
    ${literal(SENDER_NAME.FORMER_MEMBER)}
  ) else ${table.authorName} end`;
}

export function chatColumnsOf(table: InboxMessageTable) {
  return {
    agentId: sql<string>`${table.agentId}`,
    id: sql<string>`${table.chatId}`,
    seq: sql<number>`${table.seq}`.mapWith(table.seq),
    authorKind: sql<ManagerChatAuthor>`case ${table.author} when ${literal(INBOX_MESSAGE_AUTHOR.MEMBER)} then ${literal(MANAGER_CHAT_AUTHOR.PERSON)} else ${literal(MANAGER_CHAT_AUTHOR.AGENT)} end`,
    authorUserId: sql<string | null>`${table.userId}`,
    authorName: sql<string>`${authorNameOf(table)}`,
    viaClientId: sql<string | null>`${table.viaClientId}`,
    viaName: sql<
      string | null
    >`(select ${oauthClient.name} from ${oauthClient} where ${oauthClient.clientId} = ${table.viaClientId})`,
    text: sql<string>`${table.text}`,
    attachments: sql<readonly ManagerChatAttachment[]>`${table.attachments}`,
    threadRoot: sql<string | null>`${table.threadRoot}`,
    broadcast: sql<boolean>`${table.broadcast}`,
    intent: sql<ManagerChatIntent | null>`${table.intent}`,
    turnId: sql<string | null>`${table.turnId}`,
    lineId: sql<string | null>`${table.lineId}`,
    inboxMessageId: sql<
      string | null
    >`case when ${table.itemId} is not null and ${table.author} = ${literal(INBOX_MESSAGE_AUTHOR.MEMBER)} then ${table.id} end`,
    clientKey: sql<string>`${table.clientKey}`,
    createdAt: sql<Date>`${table.createdAt}`,
    editedAt: sql<Date | null>`${table.editedAt}`,
  } as const;
}

export const chatColumns = chatColumnsOf(inboxMessage);

export const SHOWN_AUTHOR_USER_ID = sql<
  string | null
>`case when ${inboxMessage.slackAuthor} is null then ${inboxMessage.userId} end`;

export const CHAT_AUTHOR_STORED = {
  [MANAGER_CHAT_AUTHOR.PERSON]: INBOX_MESSAGE_AUTHOR.MEMBER,
  [MANAGER_CHAT_AUTHOR.AGENT]: INBOX_MESSAGE_AUTHOR.AGENT,
} as const satisfies Record<ManagerChatAuthor, InboxMessageAuthor>;
