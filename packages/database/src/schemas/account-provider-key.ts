import {
  type ChatGptDeviceSettled,
  type FastAccess,
  type GeminiPlanLoginSettled,
  PROVIDER_KEY_KIND,
  type ProviderKeyKind,
  type ProviderKeyProvider,
  type ProviderKeyStatus,
} from "@repo/features/provider-key-wire";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
} from "drizzle-orm/pg-core";
import { literal, timestamptz } from "./_helpers.js";
import { member, organization, user } from "./auth.js";

export interface StoredUsageWindow {
  readonly usedPercent: number;
  readonly windowMins?: number;
  readonly model?: string;
  readonly resetsAt?: number;
}

export interface StoredResetCredits {
  readonly count: number;
  readonly credits?: readonly { readonly id: string; readonly expiresAt?: number }[];
}

export const accountProviderKey = pgTable(
  "account_provider_key",
  {
    id: text("id").primaryKey().default(sql`gen_random_uuid()::text`),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").$type<ProviderKeyProvider>().notNull(),
    kind: text("kind").$type<ProviderKeyKind>().notNull().default(PROVIDER_KEY_KIND.API_KEY),
    keyVersion: integer("key_version").notNull(),
    sealedDataKey: text("sealed_data_key").notNull(),
    sealedKey: text("sealed_key").notNull(),
    hint: text("hint").notNull(),
    status: text("status").$type<ProviderKeyStatus>().notNull(),
    statusAt: timestamptz("status_at").notNull(),
    fastAccess: text("fast_access").$type<FastAccess>(),
    accessExpiresAt: timestamptz("access_expires_at"),
    forAgents: boolean("for_agents").notNull().default(true),
    limitResetsAt: timestamptz("limit_resets_at"),
    usageWindows: jsonb("usage_windows").$type<readonly StoredUsageWindow[]>(),
    usageHeardAt: timestamptz("usage_heard_at"),
    usageAskedAt: timestamptz("usage_asked_at"),
    resetCredits: jsonb("reset_credits").$type<StoredResetCredits>(),
    offeredModels: jsonb("offered_models").$type<readonly string[]>(),
    stopAtPercent: integer("stop_at_percent"),
    position: integer("position").notNull().default(0),
    label: text("label"),
    accountEmail: text("account_email"),
    baseUrl: text("base_url"),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    index("account_provider_key_order").on(
      table.organizationId,
      table.userId,
      table.provider,
      table.kind,
      table.position,
    ),
    index("account_provider_key_workspace_order")
      .on(table.organizationId, table.provider, table.position)
      .where(sql`${table.userId} is null`),
    check(
      "account_provider_key_workspace_api_key",
      sql`${table.userId} is not null or ${table.kind} = ${literal(PROVIDER_KEY_KIND.API_KEY)}`,
    ),
    foreignKey({
      name: "account_provider_key_member_fk",
      columns: [table.organizationId, table.userId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete("cascade"),
    index("account_provider_key_user_id").on(table.userId).where(sql`${table.userId} is not null`),
  ],
);

export const accountChatGptDeviceLogin = pgTable(
  "account_chatgpt_device_login",
  {
    loginId: text("login_id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    adds: boolean("adds").notNull().default(false),
    sealedCodes: text("sealed_codes"),
    outcome: text("outcome").$type<ChatGptDeviceSettled>(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    foreignKey({
      name: "account_chatgpt_device_login_member_fk",
      columns: [table.organizationId, table.userId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete("cascade"),
    index("account_chatgpt_device_login_organization_id_user_id").on(
      table.organizationId,
      table.userId,
    ),
    index("account_chatgpt_device_login_user_id").on(table.userId),
  ],
);

export const accountGeminiPlanLogin = pgTable(
  "account_gemini_plan_login",
  {
    loginId: text("login_id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sandboxName: text("sandbox_name").notNull(),
    commandId: text("command_id"),
    codeSentAt: timestamptz("code_sent_at"),
    adds: boolean("adds").notNull().default(false),
    replaces: text("replaces"),
    outcome: text("outcome").$type<GeminiPlanLoginSettled>(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    index("account_gemini_plan_login_user").on(table.userId),
    foreignKey({
      name: "account_gemini_plan_login_member_fk",
      columns: [table.organizationId, table.userId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete("cascade"),
    index("account_gemini_plan_login_organization_id_user_id").on(
      table.organizationId,
      table.userId,
    ),
  ],
);
