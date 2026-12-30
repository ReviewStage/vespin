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
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { conversations } from "./storage.js";

export const SESSION_FILE_PREFIX = "session-files";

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
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    projectKey: text("project_key"),
    sessionId: text("session_id"),
    subpath: text("subpath"),
    createdAt: createdAt(),
  },
  (table) => [
    check("claude_session_blob_refs", sql`${table.refs} >= 0`),
    index("claude_session_blob_session_idx")
      .on(table.conversationId, table.sessionId)
      .where(sql`${table.conversationId} is not null`),
  ],
);
