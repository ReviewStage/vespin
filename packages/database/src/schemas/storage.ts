import type { AgentPayer } from "@repo/features/agent-wire";
import type { TurnFilesSummaryView } from "@repo/features/turn-files-wire";
import type { RunModelUsage, RunUsage } from "@repo/features/turn-run";
import {
  MESSAGE_ROLE,
  type MessageRole,
  type StoredMessageMetadata,
  TURN_OPEN,
  type TurnOrigin,
  type TurnStatus,
} from "@repo/wire";
import type { StoredUIMessage } from "@repo/wire/ui-messages";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  CONVERSATION_KIND,
  type ConversationKind,
  type ConversationRuntime,
  type MessageSender,
} from "../storage-vocabulary.js";
import { createdAt, literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { automation } from "./automation.js";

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

export function turnlessUserLine(table: {
  readonly role: SQLWrapper;
  readonly turnId: SQLWrapper;
}): SQL {
  return sql`(${table.role} = ${literal(MESSAGE_ROLE.USER)} and ${table.turnId} is null)`;
}

export function recordedSpokenLine(table: {
  readonly metadata: SQLWrapper;
  readonly turnId: SQLWrapper;
  readonly awaitsTurnId: SQLWrapper;
}): SQL {
  return sql`(${table.metadata} ->> 'voice_session_id' is not null and ${table.turnId} is null and ${table.awaitsTurnId} is null)`;
}

export function standingLine(table: {
  readonly withdrawnAt: SQLWrapper;
  readonly turnId: SQLWrapper;
}): SQL {
  return sql`(${table.withdrawnAt} is null or ${table.turnId} is not null)`;
}

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    seq: bigint("seq", { mode: "number" }).notNull(),
    turnId: uuid("turn_id").references((): AnyPgColumn => turns.id),
    clientId: text("client_id").notNull(),
    role: text("role").$type<MessageRole>().notNull(),
    parts: jsonb("parts").$type<StoredUIMessage["parts"]>().notNull(),
    metadata: jsonb("metadata").$type<StoredMessageMetadata>(),
    createdAt: createdAt(),
    finishedAt: timestamptz("finished_at"),
    revision: bigint("revision", { mode: "number" }),
    placedAt: timestamptz("placed_at").notNull(),
    sender: text("sender").$type<MessageSender>(),
    senderUserId: text("sender_user_id").references(() => user.id, { onDelete: "set null" }),
    senderName: text("sender_name"),
    senderModel: text("sender_model"),
    senderAgentId: uuid("sender_agent_id").references((): AnyPgColumn => agentTable.id, {
      onDelete: "set null",
    }),
    senderAutomationId: uuid("sender_automation_id").references((): AnyPgColumn => automation.id, {
      onDelete: "set null",
    }),
    viaClientId: text("via_client_id"),
    takenAfterStep: integer("taken_after_step"),
    withdrawnAt: timestamptz("withdrawn_at"),
    awaitsTurnId: uuid("awaits_turn_id").references((): AnyPgColumn => turns.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    unique("messages_conversation_client").on(table.conversationId, table.clientId),
    unique("messages_conversation_seq").on(table.conversationId, table.seq),
    index("messages_conversation_revision")
      .on(table.conversationId, table.revision)
      .where(sql`${table.revision} is not null`),
    index("messages_awaiting_line")
      .on(table.conversationId, table.seq)
      .where(turnlessUserLine(table)),
    index("messages_turn").on(table.turnId).where(sql`${table.turnId} is not null`),
    index("messages_awaits_turn")
      .on(table.awaitsTurnId)
      .where(sql`${table.awaitsTurnId} is not null`),
    index("messages_sender_agent")
      .on(table.senderAgentId)
      .where(sql`${table.senderAgentId} is not null`),
    index("messages_sender_automation")
      .on(table.senderAutomationId)
      .where(sql`${table.senderAutomationId} is not null`),
  ],
);

export interface StoredTurnUsage extends RunUsage {
  readonly byModel?: readonly RunModelUsage[];
}

export const turns = pgTable(
  "turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    origin: text("origin").$type<TurnOrigin>().notNull(),
    status: text("status").$type<TurnStatus>().notNull(),
    model: text("model"),
    reasoningEffort: text("reasoning_effort"),
    promptHash: text("prompt_hash"),
    toolSetHash: text("tool_set_hash"),
    responseIds: text("response_ids").array(),
    usage: jsonb("usage").$type<StoredTurnUsage>(),
    runtimeTurnId: text("eve_turn_id"),
    queuedAt: timestamptz("queued_at").notNull().defaultNow(),
    startedAt: timestamptz("started_at"),
    settledAt: timestamptz("settled_at"),
    failure: text("failure"),
    failureDetail: text("failure_detail"),
    cancelRequestedAt: timestamptz("cancel_requested_at"),
    leaseUntil: timestamptz("lease_until"),
    waitsUntil: timestamptz("waits_until"),
    waitsOnCap: boolean("waits_on_cap").notNull().default(false),
    waitsOnDevice: boolean("waits_on_device").notNull().default(false),
    capFrom: timestamptz("cap_from"),
    endsBy: timestamptz("ends_by"),
    attempt: bigint("attempt", { mode: "number" }).notNull().default(0),
    cancelRequestKey: text("cancel_request_key"),
    cancelRequestedBy: uuid("cancel_requested_by").references((): AnyPgColumn => agentTable.id, {
      onDelete: "set null",
    }),
    fastRefused: boolean("fast_refused").notNull().default(false),
    descriptionNotesTaken: integer("description_notes_taken").notNull().default(0),
    snapshotCommit: text("snapshot_commit"),
    snapshotHead: text("snapshot_head"),
    snapshotBranch: text("snapshot_branch"),
    files: jsonb("files").$type<TurnFilesSummaryView>(),
    payer: text("payer").$type<AgentPayer>(),
  },
  (table) => [
    index("turns_by_user").on(table.userId),
    index("turns_cancel_requested_by")
      .on(table.cancelRequestedBy)
      .where(sql`${table.cancelRequestedBy} is not null`),
    index("turns_conversation_queued").on(
      table.conversationId,
      table.queuedAt.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    index("turns_open_deadline")
      .on(table.leaseUntil)
      .where(
        sql`${table.status} in (${sql.raw(TURN_OPEN.map((status) => `'${status}'`).join(", "))})`,
      ),
  ],
);

export const dispatchWaiters = pgTable(
  "dispatch_waiters",
  {
    place: bigint("place", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    seenAt: timestamptz("seen_at").notNull().defaultNow(),
  },
  (table) => [index("dispatch_waiters_conversation_place").on(table.conversationId, table.place)],
);
