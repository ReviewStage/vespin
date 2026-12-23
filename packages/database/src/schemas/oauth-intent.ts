import type {
  ChatGptDeviceSettled,
  GeminiPlanLoginSettled,
} from "@repo/features/provider-key-wire";
import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import type { InstallIntentProvider } from "../integration-vocabulary.js";
import { OAUTH_INTENT_FLOW, type OAuthIntentFlow } from "../oauth-intent-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { accountProviderKey } from "./account-provider-key.js";
import { organization, user } from "./auth.js";

const flows = (...values: readonly OAuthIntentFlow[]) => sql.join(values.map(literal), sql`, `);

export const oauthIntent = pgTable(
  "oauth_intent",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    flow: text("flow").$type<OAuthIntentFlow>().notNull(),
    stateHash: text("state_hash"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    provider: text("provider").$type<InstallIntentProvider>(),
    installationId: bigint("installation_id", { mode: "number" }),
    sealedCodes: text("sealed_codes"),
    sandboxName: text("sandbox_name"),
    commandId: text("command_id"),
    codeSentAt: timestamptz("code_sent_at"),
    adds: boolean("adds").notNull().default(false),
    replacesKeyId: text("replaces_key_id").references(() => accountProviderKey.id, {
      onDelete: "set null",
    }),
    outcome: text("outcome").$type<ChatGptDeviceSettled | GeminiPlanLoginSettled>(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    unique("oauth_intent_state_hash").on(table.stateHash),
    index("oauth_intent_user").on(table.userId),
    index("oauth_intent_expires").on(table.expiresAt),
    check(
      "oauth_intent_flow",
      sql`${table.flow} in (${flows(...Object.values(OAUTH_INTENT_FLOW))})`,
    ),
    check(
      "oauth_intent_state",
      sql`(${table.stateHash} is not null) = (${table.flow} in (${flows(OAUTH_INTENT_FLOW.GITHUB_CONNECT, OAUTH_INTENT_FLOW.GITHUB_INSTALL, OAUTH_INTENT_FLOW.INTEGRATION_INSTALL)}))`,
    ),
    check(
      "oauth_intent_organization",
      sql`(${table.organizationId} is null) = (${table.flow} = ${literal(OAUTH_INTENT_FLOW.GITHUB_CONNECT)})`,
    ),
    check(
      "oauth_intent_provider",
      sql`(${table.provider} is not null) = (${table.flow} = ${literal(OAUTH_INTENT_FLOW.INTEGRATION_INSTALL)})`,
    ),
    check(
      "oauth_intent_sandbox",
      sql`(${table.sandboxName} is not null) = (${table.flow} = ${literal(OAUTH_INTENT_FLOW.GEMINI_PLAN)})`,
    ),
  ],
);
