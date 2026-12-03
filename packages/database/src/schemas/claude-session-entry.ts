import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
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

export const claudeSessionMarkBackfill = pgTable(
  "claude_session_mark_backfill",
  {
    conversationId: uuid("conversation_id").notNull(),
    projectKey: text("project_key").notNull(),
    sessionId: text("session_id").notNull(),
    newest: bigint("newest", { mode: "number" }).notNull(),
    markedThrough: bigint("marked_through", { mode: "number" }).notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.projectKey, table.sessionId] }),
    index("claude_session_mark_backfill_newest_idx").on(table.newest),
  ],
);

export const claudeSessionMarkScan = pgTable("claude_session_mark_scan", {
  scan: text("scan").primaryKey(),
  afterConversationId: uuid("after_conversation_id").notNull(),
  afterProjectKey: text("after_project_key").notNull(),
  afterSessionId: text("after_session_id").notNull(),
  done: boolean("done").notNull().default(false),
});
