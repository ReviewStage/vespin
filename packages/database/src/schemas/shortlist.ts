import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  SHORTLIST_STATE,
  SHORTLIST_SUBJECT,
  type ShortlistState,
  type ShortlistSubjectKind,
} from "../shortlist-vocabulary.js";
import { createdAt, literal, updatedAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { inboxMessage } from "./inbox-message.js";
import { task } from "./task.js";

export const shortlistItem = pgTable(
  "shortlist_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    note: text("note"),
    state: text("state").$type<ShortlistState>().notNull().default(SHORTLIST_STATE.ACTIVE),
    position: text("position"),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdByAgentId: uuid("created_by_agent_id").references(() => agentTable.id, {
      onDelete: "set null",
    }),
    updatedByUserId: text("updated_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedByAgentId: uuid("updated_by_agent_id").references(() => agentTable.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "shortlist_item_state",
      sql`${table.state} in (${literal(SHORTLIST_STATE.ACTIVE)}, ${literal(SHORTLIST_STATE.QUEUED)})`,
    ),
    index("shortlist_item_organization").on(table.organizationId),
  ],
);

export const shortlistItemManager = pgTable(
  "shortlist_item_manager",
  {
    shortlistItemId: uuid("shortlist_item_id")
      .notNull()
      .references(() => shortlistItem.id, { onDelete: "cascade" }),
    managerAgentId: uuid("manager_agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.shortlistItemId, table.managerAgentId] }),
    index("shortlist_item_manager_agent").on(table.managerAgentId),
  ],
);

export const shortlistItemLink = pgTable(
  "shortlist_item_link",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shortlistItemId: uuid("shortlist_item_id")
      .notNull()
      .references(() => shortlistItem.id, { onDelete: "cascade" }),
    subjectKind: text("subject_kind").$type<ShortlistSubjectKind>().notNull(),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    repository: text("repository"),
    pullRequestNumber: integer("pull_request_number"),
    inboxMessageId: uuid("inbox_message_id").references(() => inboxMessage.id, {
      onDelete: "cascade",
    }),
    position: text("position"),
  },
  (table) => [
    check(
      "shortlist_item_link_kind",
      sql`${table.subjectKind} in (${literal(SHORTLIST_SUBJECT.TASK)}, ${literal(SHORTLIST_SUBJECT.AGENT)}, ${literal(SHORTLIST_SUBJECT.PULL_REQUEST)}, ${literal(SHORTLIST_SUBJECT.THREAD)})`,
    ),
    check(
      "shortlist_item_link_subject",
      sql`num_nonnulls(${table.taskId}, ${table.agentId}, ${table.pullRequestNumber}, ${table.inboxMessageId}) = 1 and (${table.repository} is null) = (${table.pullRequestNumber} is null) and ${table.repository} = lower(${table.repository}) and (${table.subjectKind} = ${literal(SHORTLIST_SUBJECT.TASK)}) = (${table.taskId} is not null) and (${table.subjectKind} = ${literal(SHORTLIST_SUBJECT.AGENT)}) = (${table.agentId} is not null) and (${table.subjectKind} = ${literal(SHORTLIST_SUBJECT.PULL_REQUEST)}) = (${table.pullRequestNumber} is not null) and (${table.subjectKind} = ${literal(SHORTLIST_SUBJECT.THREAD)}) = (${table.inboxMessageId} is not null)`,
    ),
    index("shortlist_item_link_item").on(table.shortlistItemId),
    uniqueIndex("shortlist_item_link_task")
      .on(table.taskId, table.shortlistItemId)
      .where(sql`${table.taskId} is not null`),
    uniqueIndex("shortlist_item_link_agent")
      .on(table.agentId, table.shortlistItemId)
      .where(sql`${table.agentId} is not null`),
    uniqueIndex("shortlist_item_link_pull_request")
      .on(table.repository, table.pullRequestNumber, table.shortlistItemId)
      .where(sql`${table.pullRequestNumber} is not null`),
    uniqueIndex("shortlist_item_link_message")
      .on(table.inboxMessageId, table.shortlistItemId)
      .where(sql`${table.inboxMessageId} is not null`),
  ],
);
