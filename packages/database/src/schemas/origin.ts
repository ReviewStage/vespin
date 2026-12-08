import { type SQL, sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  ORIGIN_KIND,
  ORIGIN_LINK_HOW,
  ORIGIN_SUBJECT,
  type OriginKind,
  type OriginLinkHow,
  type OriginSubjectKind,
} from "../origin-vocabulary.js";
import { createdAt, literal } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { automationRun } from "./automation.js";
import { inboxMessage } from "./inbox-message.js";
import { task } from "./task.js";

const literals = (values: Readonly<Record<string, string>>) =>
  sql.join(Object.values(values).map(literal), sql`, `);

const allOf = (...conditions: readonly SQL[]) => sql.join([...conditions], sql` and `);

export const origin = pgTable(
  "origin",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind").$type<OriginKind>().notNull(),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    chatId: text("chat_id"),
    slackChannel: text("slack_channel"),
    slackTs: text("slack_ts"),
    automationRunId: uuid("automation_run_id").references(() => automationRun.id, {
      onDelete: "cascade",
    }),
    requesterUserId: text("requester_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    check("origin_kind", sql`${table.kind} in (${literals(ORIGIN_KIND)})`),
    check(
      "origin_source",
      allOf(
        sql`(${table.kind} = ${literal(ORIGIN_KIND.MEMBER_MESSAGE)}) = (${table.chatId} is not null)`,
        sql`(${table.kind} in (${literal(ORIGIN_KIND.MEMBER_MESSAGE)}, ${literal(ORIGIN_KIND.INITIATIVE)})) = (${table.agentId} is not null)`,
        sql`(${table.kind} = ${literal(ORIGIN_KIND.SLACK_MESSAGE)}) = (${table.slackChannel} is not null)`,
        sql`(${table.slackChannel} is null) = (${table.slackTs} is null)`,
        sql`(${table.kind} = ${literal(ORIGIN_KIND.AUTOMATION_RUN)}) = (${table.automationRunId} is not null)`,
      ),
    ),
    foreignKey({
      name: "origin_member_message_line",
      columns: [table.agentId, table.chatId],
      foreignColumns: [inboxMessage.agentId, inboxMessage.chatId],
    }).onDelete("cascade"),
    index("origin_organization").on(table.organizationId),
    index("origin_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    uniqueIndex("origin_member_message")
      .on(table.agentId, table.chatId)
      .where(sql`${table.chatId} is not null`),
    uniqueIndex("origin_slack_message")
      .on(table.organizationId, table.slackChannel, table.slackTs)
      .where(sql`${table.slackTs} is not null`),
    uniqueIndex("origin_automation_run")
      .on(table.automationRunId)
      .where(sql`${table.automationRunId} is not null`),
    index("origin_requester")
      .on(table.requesterUserId)
      .where(sql`${table.requesterUserId} is not null`),
  ],
);

export const originLink = pgTable(
  "origin_link",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    originId: uuid("origin_id")
      .notNull()
      .references(() => origin.id, { onDelete: "cascade" }),
    subjectKind: text("subject_kind").$type<OriginSubjectKind>().notNull(),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    repository: text("repository"),
    pullRequestNumber: integer("pull_request_number"),
    inboxMessageId: uuid("inbox_message_id").references(() => inboxMessage.id, {
      onDelete: "cascade",
    }),
    automationRunId: uuid("automation_run_id").references(() => automationRun.id, {
      onDelete: "cascade",
    }),
    how: text("how").$type<OriginLinkHow>().notNull(),
    position: integer("position").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check("origin_link_kind", sql`${table.subjectKind} in (${literals(ORIGIN_SUBJECT)})`),
    check("origin_link_how", sql`${table.how} in (${literals(ORIGIN_LINK_HOW)})`),
    check("origin_link_position", sql`${table.position} >= 0`),
    check(
      "origin_link_subject",
      allOf(
        sql`num_nonnulls(${table.taskId}, ${table.agentId}, ${table.pullRequestNumber}, ${table.inboxMessageId}, ${table.automationRunId}) = 1`,
        sql`(${table.repository} is null) = (${table.pullRequestNumber} is null)`,
        sql`${table.repository} = lower(${table.repository})`,
        sql`(${table.subjectKind} = ${literal(ORIGIN_SUBJECT.TASK)}) = (${table.taskId} is not null)`,
        sql`(${table.subjectKind} = ${literal(ORIGIN_SUBJECT.AGENT)}) = (${table.agentId} is not null)`,
        sql`(${table.subjectKind} = ${literal(ORIGIN_SUBJECT.PULL_REQUEST)}) = (${table.pullRequestNumber} is not null)`,
        sql`(${table.subjectKind} in (${literal(ORIGIN_SUBJECT.MESSAGE)}, ${literal(ORIGIN_SUBJECT.ASK)})) = (${table.inboxMessageId} is not null)`,
        sql`(${table.subjectKind} = ${literal(ORIGIN_SUBJECT.RUN)}) = (${table.automationRunId} is not null)`,
      ),
    ),
    index("origin_link_origin").on(table.originId),
    uniqueIndex("origin_link_task")
      .on(table.taskId, table.originId)
      .where(sql`${table.taskId} is not null`),
    uniqueIndex("origin_link_task_position")
      .on(table.taskId, table.position)
      .where(sql`${table.taskId} is not null`),
    uniqueIndex("origin_link_agent")
      .on(table.agentId, table.originId)
      .where(sql`${table.agentId} is not null`),
    uniqueIndex("origin_link_agent_position")
      .on(table.agentId, table.position)
      .where(sql`${table.agentId} is not null`),
    uniqueIndex("origin_link_pull_request")
      .on(table.repository, table.pullRequestNumber, table.originId)
      .where(sql`${table.pullRequestNumber} is not null`),
    uniqueIndex("origin_link_pull_request_position")
      .on(table.repository, table.pullRequestNumber, table.position)
      .where(sql`${table.pullRequestNumber} is not null`),
    uniqueIndex("origin_link_message")
      .on(table.inboxMessageId, table.originId)
      .where(sql`${table.inboxMessageId} is not null`),
    uniqueIndex("origin_link_message_position")
      .on(table.inboxMessageId, table.position)
      .where(sql`${table.inboxMessageId} is not null`),
    uniqueIndex("origin_link_run")
      .on(table.automationRunId, table.originId)
      .where(sql`${table.automationRunId} is not null`),
    uniqueIndex("origin_link_run_position")
      .on(table.automationRunId, table.position)
      .where(sql`${table.automationRunId} is not null`),
  ],
);
