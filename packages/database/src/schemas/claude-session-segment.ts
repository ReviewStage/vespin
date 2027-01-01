import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { conversations } from "./storage.js";

export const claudeSessionSegment = pgTable(
  "claude_session_segment",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    projectKey: text("project_key").notNull(),
    sessionId: text("session_id").notNull(),
    subpath: text("subpath"),
    blobKey: text("blob_key").notNull(),
    byteCount: integer("byte_count").notNull(),
    asideByteCount: integer("aside_byte_count").notNull(),
    opens: boolean("opens").notNull(),
    entryUuids: text("entry_uuids").array().notNull(),
    mcpPrefixes: text("mcp_prefixes").array().notNull(),
    compacts: boolean("compacts").notNull(),
    resumeUuid: text("resume_uuid"),
    createdAt: createdAt(),
  },
  (table) => [
    index("claude_session_segment_key_idx").on(
      table.conversationId,
      table.sessionId,
      table.projectKey,
      table.subpath,
      table.id,
    ),
  ],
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
