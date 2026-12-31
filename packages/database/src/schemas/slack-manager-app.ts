import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { SLACK_MANAGER_APP_STATE, type SlackManagerAppState } from "../storage-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";

export const slackManagerApp = pgTable(
  "slack_manager_app",
  {
    agentId: uuid("agent_id")
      .primaryKey()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    teamId: text("team_id").notNull(),
    appId: text("app_id").notNull(),
    clientId: text("client_id").notNull(),
    handle: text("handle"),
    handlePicked: boolean("handle_picked").notNull().default(false),
    sealedClientSecret: text("sealed_client_secret").notNull(),
    sealedSigningSecret: text("sealed_signing_secret").notNull(),
    sealedBotToken: text("sealed_bot_token"),
    botUserId: text("bot_user_id"),
    botId: text("bot_id"),
    botScopes: text("bot_scopes").array(),
    state: text("state").$type<SlackManagerAppState>().notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("slack_manager_app_app_id").on(t.appId),
    index("slack_manager_app_organization").on(t.organizationId),
    check(
      "slack_manager_app_state",
      sql`${t.state} in (${sql.join(
        Object.values(SLACK_MANAGER_APP_STATE).map((state) => literal(state)),
        sql`, `,
      )})`,
    ),
    check(
      "slack_manager_app_install_whole",
      sql`num_nonnulls(${t.sealedBotToken}, ${t.botUserId}, ${t.botId}, ${t.botScopes}) = case when ${t.state} = ${literal(SLACK_MANAGER_APP_STATE.INSTALLED)} then 4 else 0 end`,
    ),
    index("slack_manager_app_created_by_user_id")
      .on(t.createdByUserId)
      .where(sql`${t.createdByUserId} is not null`),
  ],
);
