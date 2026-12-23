import { type ManagerNotice, managerNoticeSchema } from "@repo/features/agent-wire";
import { and, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { chatColumns, inboxMessage } from "../schemas/inbox-message.js";
import { READ_KEY, readTable } from "../schemas/read.js";
import type { AgentStoreEffect } from "./agent-store.js";

const markLooked = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    now: Schema.Date,
    opened: Schema.Boolean,
  }),
  Result: TxidRowSchema,
  execute: ({ userId, agentId, now, opened }) =>
    Database.use((db) =>
      db
        .insert(readTable)
        .values({ userId, agentId, readThrough: now })
        .onConflictDoUpdate({
          ...READ_KEY.AGENT,
          set: {
            readThrough: sql`greatest(${readTable.readThrough}, excluded.read_through)`,
            ...(opened ? { markedUnread: false } : undefined),
          },
        })
        .returning(TXID_RETURNING),
    ),
});

const markUnread = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String, through: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ userId, agentId, through }) =>
    Database.use((db) =>
      db
        .insert(readTable)
        .values({ userId, agentId, readThrough: through, markedUnread: true })
        .onConflictDoUpdate({
          ...READ_KEY.AGENT,
          set: { readThrough: sql`excluded.read_through`, markedUnread: true },
        })
        .returning(TXID_RETURNING),
    ),
});

const stampSaid = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, now: Schema.Date }),
  execute: ({ agentId, now }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ saidAt: sql`greatest(${agentTable.saidAt}, ${now.toISOString()}::timestamptz)` })
        .where(eq(agentTable.id, agentId)),
    ),
});

const stampNotice = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, notice: managerNoticeSchema }),
  execute: ({ agentId, notice }) =>
    Database.use((db) => db.update(agentTable).set({ notice }).where(eq(agentTable.id, agentId))),
});

const CHAT_MARK = alias(readTable, "chat_mark");

const THREAD_MARK = alias(readTable, "thread_mark");

const THREAD_ROOT = alias(inboxMessage, "thread_root_message");

const findUnreadMessage = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    messageId: Schema.String,
  }),
  Result: Schema.Struct({ text: Schema.String }),
  execute: ({ userId, agentId, messageId }) =>
    Database.use((db) =>
      db
        .select({ text: chatColumns.text })
        .from(inboxMessage)
        .leftJoin(
          CHAT_MARK,
          and(
            eq(CHAT_MARK.agentId, agentId),
            eq(CHAT_MARK.userId, userId),
            isNull(CHAT_MARK.threadRootMessageId),
          ),
        )
        .leftJoin(
          THREAD_ROOT,
          and(
            eq(THREAD_ROOT.agentId, inboxMessage.agentId),
            sql`${THREAD_ROOT.chatId} = coalesce(${chatColumns.threadRoot}, ${chatColumns.id})`,
          ),
        )
        .leftJoin(
          THREAD_MARK,
          and(eq(THREAD_MARK.userId, userId), eq(THREAD_MARK.threadRootMessageId, THREAD_ROOT.id)),
        )
        .where(
          and(
            eq(chatColumns.agentId, agentId),
            eq(chatColumns.id, messageId),
            sql`coalesce(greatest(${CHAT_MARK.readThrough}, ${THREAD_MARK.readThrough}) < ${chatColumns.createdAt}, true)`,
          ),
        ),
    ),
});

export function markAgentRead(
  userId: string,
  agentId: string,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markLooked({ userId, agentId, now, opened: true }), (rows) => rows[0]?.txid);
}

export function markAgentSeen(
  userId: string,
  agentId: string,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markLooked({ userId, agentId, now, opened: false }), (rows) => rows[0]?.txid);
}

export function markAgentUnread(
  userId: string,
  agentId: string,
  through: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markUnread({ userId, agentId, through }), (rows) => rows[0]?.txid);
}

export function stampAgentSaid(agentId: string, now: Date): AgentStoreEffect<void> {
  return stampSaid({ agentId, now });
}

export function stampManagerNotice(agentId: string, notice: ManagerNotice): AgentStoreEffect<void> {
  return stampNotice({ agentId, notice });
}

export function readUnreadManagerMessage(
  userId: string,
  agentId: string,
  messageId: string,
): AgentStoreEffect<Option.Option<string>> {
  return Effect.map(
    findUnreadMessage({ userId, agentId, messageId }),
    Option.map(({ text }) => text),
  );
}
