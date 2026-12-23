import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  CONVERSATION_KIND,
  type ConversationKind,
  type ConversationRuntime,
} from "../storage-vocabulary.js";
import { createdAt, literal, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ConversationKind>().notNull(),
    title: text("title"),
    parentConversationId: uuid("parent_conversation_id").references(
      (): AnyPgColumn => conversations.id,
      { onDelete: "cascade" },
    ),
    runtimeSessionId: text("runtime_session_id"),
    createdAt: createdAt(),
    lastActivityAt: timestamptz("last_activity_at").notNull().defaultNow(),
    nextMessageSeq: bigint("next_message_seq", { mode: "number" }).notNull().default(1),
    journalRevision: bigint("journal_revision", { mode: "number" }).notNull().default(0),
    label: text("label"),
    expectsCompletion: boolean("expects_completion").notNull().default(true),
    runtime: text("runtime").$type<ConversationRuntime>(),
    nativeSession: text("native_session"),
    nativeSequence: bigint("native_sequence", { mode: "number" }),
    nativeProjection: jsonb("native_projection"),
    rewoundRevision: bigint("rewound_revision", { mode: "number" }),
    nativeRewind: text("native_rewind"),
    nativeHanded: jsonb("native_handed"),
    dispatchClaim: uuid("dispatch_claim"),
    dispatchClaimedAt: timestamptz("dispatch_claimed_at"),
    dispatchLine: uuid("dispatch_line"),
  },
  (table) => [
    uniqueIndex("conversations_standing_main")
      .on(table.userId)
      .where(sql`${table.kind} = ${literal(CONVERSATION_KIND.MAIN)}`),
    index("conversations_user_kind").on(table.userId, table.kind),
    index("conversations_runtime_session")
      .on(table.runtimeSessionId)
      .where(sql`${table.runtimeSessionId} is not null`),
    index("conversations_parent")
      .on(table.parentConversationId)
      .where(sql`${table.parentConversationId} is not null`),
  ],
);
