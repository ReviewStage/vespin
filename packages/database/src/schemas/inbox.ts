import type { InboxStatus } from "@repo/features/inbox-wire";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { searchDocument, trigramIndexed } from "../search-expressions.js";
import { CLOSE_NOTICE, type CloseNotice } from "../storage-vocabulary.js";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { inboxMessage } from "./inbox-message.js";
import { task } from "./task.js";

export const inboxItem = pgTable(
  "inbox_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    addresseeId: text("addressee_id").references(() => user.id, { onDelete: "set null" }),
    key: text("key").notNull(),
    revision: integer("revision").notNull(),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    needsReply: boolean("needs_reply").notNull(),
    status: text("status").$type<InboxStatus>().notNull(),
    answerKey: text("answer_key"),
    answeredBy: text("answered_by").references(() => user.id, { onDelete: "set null" }),
    closedReason: text("closed_reason"),
    closedBy: text("closed_by").references(() => user.id, { onDelete: "set null" }),
    closeNotice: text("close_notice").$type<CloseNotice>(),
    postedAt: timestamptz("posted_at").notNull(),
    memberWroteLast: boolean("member_wrote_last").notNull().default(false),
    settledAt: timestamptz("settled_at"),
    updatedAt: timestamptz("updated_at").notNull(),
    touched: integer("touched").notNull().default(0),
    readThrough: timestamptz("read_through"),
    openAskMessageId: uuid("open_ask_message_id").references((): AnyPgColumn => inboxMessage.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    uniqueIndex("inbox_item_agent_key").on(table.agentId, table.key),
    index("inbox_item_task_updated").on(table.taskId, table.updatedAt),
    index("inbox_item_org_updated").on(table.organizationId, table.updatedAt),
    index("inbox_item_user_status_updated").on(table.userId, table.status, table.updatedAt),
    index("inbox_item_close_untold")
      .on(table.settledAt)
      .where(
        sql`${table.closeNotice} in (${sql.raw(`'${CLOSE_NOTICE.HELD}', '${CLOSE_NOTICE.TELLING}'`)})`,
      ),
    index("inbox_item_search").using("gin", searchDocument(table.title)),
    index("inbox_item_search_trigram").using("gin", trigramIndexed(table.title)),
    index("inbox_item_addressee_id")
      .on(table.addresseeId)
      .where(sql`${table.addresseeId} is not null`),
    index("inbox_item_answered_by")
      .on(table.answeredBy)
      .where(sql`${table.answeredBy} is not null`),
    index("inbox_item_closed_by").on(table.closedBy).where(sql`${table.closedBy} is not null`),
    index("inbox_item_open_ask_message_id")
      .on(table.openAskMessageId)
      .where(sql`${table.openAskMessageId} is not null`),
  ],
);
