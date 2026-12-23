import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";

export const AGENT_SANDBOX_STATE = {
  LIVE: "live",
  RELEASING: "releasing",
  RELEASED: "released",
} as const;

export type AgentSandboxState = (typeof AGENT_SANDBOX_STATE)[keyof typeof AGENT_SANDBOX_STATE];

export const AGENT_SANDBOX_TRANSITIONS = {
  [AGENT_SANDBOX_STATE.LIVE]: [AGENT_SANDBOX_STATE.RELEASING, AGENT_SANDBOX_STATE.RELEASED],
  [AGENT_SANDBOX_STATE.RELEASING]: [AGENT_SANDBOX_STATE.LIVE, AGENT_SANDBOX_STATE.RELEASED],
  [AGENT_SANDBOX_STATE.RELEASED]: [AGENT_SANDBOX_STATE.LIVE],
} as const satisfies Record<AgentSandboxState, readonly AgentSandboxState[]>;

export const agentSandboxTable = pgTable(
  "agent_sandbox",
  {
    sandboxName: text("sandbox_name").primaryKey(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    usedAt: timestamptz("used_at").notNull(),
    state: text("state").$type<AgentSandboxState>().notNull().default(AGENT_SANDBOX_STATE.LIVE),
    bootingSince: timestamptz("booting_since"),
    releaseAttemptedAt: timestamptz("release_attempted_at"),
    deletePendingSince: timestamptz("delete_pending_since"),
  },
  (table) => [
    index("agent_sandbox_agent").on(table.agentId),
    index("agent_sandbox_used").on(table.usedAt),
    index("agent_sandbox_delete_pending")
      .on(table.deletePendingSince)
      .where(sql`${table.deletePendingSince} is not null`),
    check(
      "agent_sandbox_released_booted",
      sql`${table.state} <> ${literal(AGENT_SANDBOX_STATE.RELEASED)} or ${table.bootingSince} is null`,
    ),
  ],
);

export const agentSandboxTerminalTable = pgTable(
  "agent_sandbox_terminal",
  {
    sandboxName: text("sandbox_name")
      .notNull()
      .references(() => agentSandboxTable.sandboxName, { onDelete: "cascade" }),
    terminalId: text("terminal_id").notNull(),
    openedAt: timestamptz("opened_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.sandboxName, table.terminalId] })],
);

export const AGENT_SANDBOX_BEAT_KIND = {
  TERMINAL: "terminal",
  FORWARD: "forward",
  VIEW: "view",
  CHAT: "chat",
  COPY: "copy",
} as const;

export type AgentSandboxBeatKind =
  (typeof AGENT_SANDBOX_BEAT_KIND)[keyof typeof AGENT_SANDBOX_BEAT_KIND];

export const agentSandboxBeatTable = pgTable(
  "agent_sandbox_beat",
  {
    sandboxName: text("sandbox_name")
      .notNull()
      .references(() => agentSandboxTable.sandboxName, { onDelete: "cascade" }),
    kind: text("kind").$type<AgentSandboxBeatKind>().notNull(),
    holder: text("holder").notNull(),
    beatAt: timestamptz("beat_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.sandboxName, table.kind, table.holder] })],
);
