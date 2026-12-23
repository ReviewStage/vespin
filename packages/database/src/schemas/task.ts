import type { FromMessage } from "@repo/features/agent-wire";
import type { DescriptionAgentEdit } from "@repo/features/description-notes";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import {
  DESCRIPTION_ACTOR,
  type DescriptionActor,
  type DescriptionEdits,
  TASK_MODE,
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskCreatorActor,
  type TaskMode,
  type TaskPriority,
  type TaskStatus,
} from "@repo/features/task-wire";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  type PgTableExtraConfigValue,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { taskSearchDocument, trigramIndexed } from "../search-expressions.js";
import { VISIBILITY, type Visibility } from "../storage-vocabulary.js";
import { createdAt, timestamptz, updatedAt } from "./_helpers.js";
import { agentTable, type StoredArchive } from "./agent.js";
import { organization, user } from "./auth.js";

export const task = pgTable(
  "task",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    number: integer("number").notNull(),
    parentTaskId: uuid("parent_task_id").references((): AnyPgColumn => task.id, {
      onDelete: "set null",
    }),
    mode: text("mode").$type<TaskMode>().notNull().default(TASK_MODE.AGENT),
    status: text("status").$type<TaskStatus>().notNull().default(TASK_STATUS.TODO),
    priority: text("priority").$type<TaskPriority>().notNull().default(TASK_PRIORITY.NONE),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    managerAgentId: uuid("manager_agent_id").references((): AnyPgColumn => agentTable.id, {
      onDelete: "set null",
    }),
    visibility: text("visibility").$type<Visibility>().notNull().default(VISIBILITY.PUBLIC),
    creatorActor: text("creator_actor")
      .$type<TaskCreatorActor>()
      .notNull()
      .default(DESCRIPTION_ACTOR.DEVELOPER),
    creatorAgentId: uuid("creator_agent_id").references((): AnyPgColumn => agentTable.id, {
      onDelete: "set null",
    }),
    agentEdits: jsonb("agent_edits")
      .$type<readonly DescriptionAgentEdit[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    description: text("description").notNull(),
    descriptionEdits: jsonb("description_edits").$type<DescriptionEdits>(),
    headSeq: integer("head_seq"),
    repository: text("repository"),
    githubAccess: text("github_access").$type<GitHubAccess>().notNull().default(GITHUB_ACCESS.APP),
    brief: text("brief"),
    completedAt: timestamptz("completed_at"),
    doneBy: jsonb("done_by").$type<StoredArchive>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    readThrough: timestamptz("read_through"),
    fromMessage: jsonb("from_message").$type<FromMessage>(),
  },
  (table): PgTableExtraConfigValue[] => [
    index("task_user_created").on(table.userId, table.createdAt),
    index("task_organization_created").on(table.organizationId, table.createdAt),
    uniqueIndex("task_organization_number").on(table.organizationId, table.number),
    index("task_organization_assignee").on(table.organizationId, table.assigneeId),
    index("task_organization_manager").on(table.organizationId, table.managerAgentId),
    index("task_parent").on(table.parentTaskId).where(sql`${table.parentTaskId} is not null`),
    index("task_from_message")
      .on(sql`(${table.fromMessage}->>'agentId')`, sql`(${table.fromMessage}->>'chatId')`)
      .where(sql`${table.fromMessage} is not null`),
    index("task_search").using("gin", taskSearchDocument(table)),
    index("task_name_search_trigram").using("gin", trigramIndexed(table.name)),
    index("task_description_search_trigram").using("gin", trigramIndexed(table.description)),
    check("task_parent_not_self", sql`${table.parentTaskId} <> ${table.id}`),
    foreignKey({
      name: "task_head_revision_fk",
      columns: [table.id, table.headSeq],
      foreignColumns: [descriptionRevision.taskId, descriptionRevision.seq],
    }),
  ],
);

export const descriptionRevision = pgTable(
  "description_revision",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    actor: text("actor").$type<DescriptionActor>().notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    viaClientId: text("via_client_id"),
    description: text("description").notNull(),
    changes: integer("changes").notNull(),
    startedAt: timestamptz("started_at").notNull(),
    at: timestamptz("at").notNull(),
    restoredFrom: integer("restored_from"),
    agentEdits: jsonb("agent_edits").$type<readonly DescriptionAgentEdit[]>(),
  },
  (table) => [primaryKey({ columns: [table.taskId, table.seq] })],
);

export const taskNumberCounter = pgTable("task_number_counter", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  lastNumber: integer("last_number").notNull(),
});

export const taskNumberForward = pgTable(
  "task_number_forward",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.number] }),
    index("task_number_forward_task").on(table.taskId),
  ],
);
