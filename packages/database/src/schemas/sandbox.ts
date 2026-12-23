import type { DeviceArch } from "@repo/features/device-agent-wire";
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import {
  AGENT_SANDBOX_STATE,
  type AgentSandboxBeatKind,
  type AgentSandboxState,
} from "./agent-sandbox.js";
import { organization, user } from "./auth.js";
import { device } from "./device.js";
import {
  HOST_SANDBOX_KIND,
  HOST_SANDBOX_STATE,
  type HostSandboxKind,
  type HostSandboxState,
} from "./host-sandbox.js";

const oneOf = (values: Readonly<Record<string, string>>) =>
  sql.join(Object.values(values).map(literal), sql`, `);

export const sandboxTable = pgTable(
  "sandbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider"),
    providerRef: text("provider_ref").notNull().unique("sandbox_provider_ref"),
    kind: text("kind").$type<HostSandboxKind>().notNull(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    deviceId: uuid("device_id").references(() => device.id, { onDelete: "set null" }),
    state: text("state").$type<AgentSandboxState>(),
    usedAt: timestamptz("used_at"),
    bootingSince: timestamptz("booting_since"),
    releaseAttemptedAt: timestamptz("release_attempted_at"),
    deletePendingSince: timestamptz("delete_pending_since"),
    desiredState: text("desired_state").$type<HostSandboxState>(),
    startedAt: timestamptz("started_at"),
    lastUsedAt: timestamptz("last_used_at"),
    session: text("session"),
    imageDigest: text("image_digest"),
    arch: text("arch").$type<DeviceArch>(),
    tags: jsonb("tags").$type<Readonly<Record<string, string>>>(),
    createdAt: createdAt(),
  },
  (table) => [
    index("sandbox_organization").on(table.organizationId),
    index("sandbox_user").on(table.userId),
    index("sandbox_agent").on(table.agentId),
    index("sandbox_device").on(table.deviceId),
    check("sandbox_kind", sql`${table.kind} in (${oneOf(HOST_SANDBOX_KIND)})`),
    check("sandbox_state", sql`${table.state} in (${oneOf(AGENT_SANDBOX_STATE)})`),
    check("sandbox_desired_state", sql`${table.desiredState} in (${oneOf(HOST_SANDBOX_STATE)})`),
  ],
);

export const sandboxPresenceTable = pgTable(
  "sandbox_presence",
  {
    sandboxId: uuid("sandbox_id")
      .notNull()
      .references(() => sandboxTable.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AgentSandboxBeatKind>().notNull(),
    holder: text("holder").notNull(),
    beatAt: timestamptz("beat_at").notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.sandboxId, table.kind, table.holder] })],
);
