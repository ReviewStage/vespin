import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { SLACK_THREAD_ORIGIN, type SlackThreadOrigin } from "../storage-vocabulary.js";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";
import { inboxMessage } from "./inbox-message.js";

export const slackInstallation = pgTable(
  "slack_installation",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    teamId: text("team_id").notNull(),
    teamName: text("team_name").notNull(),
    defaultRepository: text("default_repository"),
    linkedByUserId: text("linked_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    botKeyVersion: integer("bot_key_version"),
    botSealedDataKey: text("bot_sealed_data_key"),
    botSealedToken: text("bot_sealed_token"),
    botUserId: text("bot_user_id"),
    botScopes: text("bot_scopes").array(),
    botId: text("bot_id"),
    appId: text("app_id"),
    enterpriseId: text("enterprise_id"),
    isEnterpriseInstall: boolean("is_enterprise_install").notNull().default(false),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [
    check(
      "slack_installation_bot_token_whole",
      sql`num_nonnulls(${t.botKeyVersion}, ${t.botSealedDataKey}, ${t.botSealedToken}, ${t.botUserId}, ${t.botScopes}, ${t.botId}, ${t.appId}) in (0, 7)`,
    ),
    index("slack_installation_linked_by_user_id")
      .on(t.linkedByUserId)
      .where(sql`${t.linkedByUserId} is not null`),
  ],
);

export const slackMember = pgTable(
  "slack_member",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => slackInstallation.organizationId, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slackUserId: text("slack_user_id"),
    lookedUpAt: timestamptz("looked_up_at").notNull(),
    sealedUserToken: text("sealed_user_token"),
    userScopes: text("user_scopes").array(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    check(
      "slack_member_user_token_whole",
      sql`num_nonnulls(${t.sealedUserToken}, ${t.userScopes}) in (0, 2) and (${t.sealedUserToken} is null or ${t.slackUserId} is not null)`,
    ),
    index("slack_member_user_id").on(t.userId),
  ],
);

export const slackAgentThread = pgTable(
  "slack_agent_thread",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => slackInstallation.organizationId, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    threadTs: text("thread_ts").notNull(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    postedTurnId: text("posted_turn_id"),
    createdAt: timestamptz("created_at").notNull(),
    origin: text("origin").$type<SlackThreadOrigin>().notNull().default(SLACK_THREAD_ORIGIN.START),
    activeAt: timestamptz("active_at").notNull().defaultNow(),
    startTs: text("start_ts"),
    chatRoot: text("chat_root"),
    chatRootAt: timestamptz("chat_root_at"),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.channelId, t.threadTs] }),
    index("slack_agent_thread_agent_id").on(t.agentId),
    uniqueIndex("slack_agent_thread_chat_root")
      .on(t.agentId, t.chatRoot)
      .where(sql`${t.chatRoot} is not null`),
    index("slack_agent_thread_user_id").on(t.userId),
  ],
);

export const slackChannelRepository = pgTable(
  "slack_channel_repository",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => slackInstallation.organizationId, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    repository: text("repository").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.channelId] })],
);

export const slackChatMessage = pgTable(
  "slack_chat_message",
  {
    agentId: uuid("agent_id").notNull(),
    chatId: text("chat_id").notNull(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => slackInstallation.organizationId, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    ts: text("ts").notNull(),
    managerApp: boolean("manager_app").notNull(),
    direct: boolean("direct").notNull().default(false),
    asMember: boolean("as_member").notNull().default(false),
    createdAt: timestamptz("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.agentId, t.chatId] }),
    index("slack_chat_message_place").on(t.organizationId, t.channelId, t.ts),
    foreignKey({
      name: "slack_chat_message_chat",
      columns: [t.agentId, t.chatId],
      foreignColumns: [inboxMessage.agentId, inboxMessage.chatId],
    }).onDelete("cascade"),
  ],
);

export const slackHeardMessage = pgTable(
  "slack_heard_message",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => slackInstallation.organizationId, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    ts: text("ts").notNull(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    chatId: text("chat_id"),
    managerApp: boolean("manager_app").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.channelId, t.ts, t.agentId] }),
    index("slack_heard_message_agent_id").on(t.agentId),
    index("slack_heard_message_user_id").on(t.userId),
  ],
);
