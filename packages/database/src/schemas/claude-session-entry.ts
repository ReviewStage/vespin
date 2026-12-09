import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { conversations } from "./storage.js";

export const RESUME_ROLE = {
  CONVERSATION: "conversation",
  COMPACTION: "compaction",
  OTHER: "other",
} as const;

export type ResumeRole = (typeof RESUME_ROLE)[keyof typeof RESUME_ROLE];

export const claudeSessionEntries = pgTable(
  "claude_session_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    projectKey: text("project_key").notNull(),
    sessionId: text("session_id").notNull(),
    subpath: text("subpath"),
    entry: jsonb("entry").notNull(),
    opens: boolean("opens").notNull().default(false),
    resumeRole: text("resume_role").$type<ResumeRole>(),
    entryUuid: text("entry_uuid"),
    resumeFrom: bigint("resume_from", { mode: "number" }),
    blobKeys: text("blob_keys").array(),
    blobBytes: bigint("blob_bytes", { mode: "number" }),
    createdAt: createdAt(),
  },
  (table) => [
    index("claude_session_entries_key_idx").on(
      table.conversationId,
      table.projectKey,
      table.sessionId,
      table.subpath,
      table.id,
    ),
    index("claude_session_entries_opens_idx")
      .on(table.conversationId, table.sessionId)
      .where(sql`${table.opens}`),
  ],
);

export const claudeBrokenSessions = pgTable(
  "claude_broken_sessions",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.sessionId] })],
);

export const claudeSessionBlob = pgTable(
  "claude_session_blob",
  {
    key: text("key").primaryKey(),
    refs: integer("refs").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [check("claude_session_blob_refs", sql`${table.refs} >= 0`)],
);

export const claudeSessionBlobBackfill = pgTable(
  "claude_session_blob_backfill",
  {
    id: integer("id").primaryKey().default(1),
    after: bigint("after", { mode: "number" }).notNull().default(0),
    pass: smallint("pass").notNull().default(1),
    passed: bigint("passed", { mode: "number" }).array().notNull().default(sql`'{}'::bigint[]`),
    leasedUntil: timestamptz("leased_until"),
  },
  (table) => [check("claude_session_blob_backfill_one", sql`${table.id} = 1`)],
);
