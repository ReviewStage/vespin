import { type ManagerNotice, managerNoticeSchema } from "@repo/features/agent-wire";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { agentRead } from "../schemas/agent-read.js";
import { chatColumns, inboxMessage } from "../schemas/inbox-message.js";
import { threadRead } from "../schemas/thread-read.js";
import { THREAD_KIND } from "../thread-read-vocabulary.js";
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
        .insert(agentRead)
        .values({ userId, agentId, readThrough: now })
        .onConflictDoUpdate({
          target: [agentRead.userId, agentRead.agentId],
          set: {
            readThrough: sql`greatest(${agentRead.readThrough}, excluded.read_through)`,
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
        .insert(agentRead)
        .values({ userId, agentId, readThrough: through, markedUnread: true })
        .onConflictDoUpdate({
          target: [agentRead.userId, agentRead.agentId],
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

const findUnreadNotice = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    messageId: Schema.String,
  }),
  Result: Schema.Struct({ notice: managerNoticeSchema }),
  execute: ({ userId, agentId, messageId }) =>
    Database.use((db) =>
      db
        .select({ notice: agentTable.notice })
        .from(agentTable)
        .innerJoin(
          inboxMessage,
          and(eq(chatColumns.agentId, agentTable.id), eq(chatColumns.id, messageId)),
        )
        .leftJoin(
          agentRead,
          and(eq(agentRead.agentId, agentTable.id), eq(agentRead.userId, userId)),
        )
        .leftJoin(
          threadRead,
          and(
            eq(threadRead.agentId, agentTable.id),
            eq(threadRead.userId, userId),
            eq(threadRead.threadKind, THREAD_KIND.MANAGER_CHAT),
            sql`${threadRead.threadId} = coalesce(${chatColumns.threadRoot}, ${chatColumns.id})`,
          ),
        )
        .where(
          and(
            eq(agentTable.id, agentId),
            sql`${agentTable.notice} ->> 'messageId' = ${messageId}`,
            sql`${agentTable.notice} ->> 'to' = ${userId}`,
            sql`coalesce(greatest(${agentRead.readThrough}, ${threadRead.readThrough}) < ${chatColumns.createdAt}, true)`,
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

export function readUnreadManagerNotice(
  userId: string,
  agentId: string,
  messageId: string,
): AgentStoreEffect<Option.Option<ManagerNotice>> {
  return Effect.map(
    findUnreadNotice({ userId, agentId, messageId }),
    Option.map(({ notice }) => notice),
  );
}
