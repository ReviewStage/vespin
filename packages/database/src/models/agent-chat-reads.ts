import { type ManagerNotice, managerNoticeSchema } from "@repo/features/agent-wire";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { AccountDatabase } from "../core/scoped-db.js";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { chatColumns, inboxMessage } from "../schemas/inbox-message.js";
import { readState } from "../schemas/read-state.js";
import { threadRead } from "../schemas/thread-read.js";
import { THREAD_KIND } from "../thread-read-vocabulary.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { markTargetRead, markTargetSeen, markTargetUnread, readersMarkOn } from "./read-state.js";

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
        .leftJoin(readState, readersMarkOn({ userId }, READ_STATE_TARGET.AGENT, agentId))
        .leftJoin(
          threadRead,
          and(
            eq(threadRead.agentId, agentId),
            eq(threadRead.userId, userId),
            eq(threadRead.threadKind, THREAD_KIND.MANAGER_CHAT),
            sql`${threadRead.threadId} = coalesce(${chatColumns.threadRoot}, ${chatColumns.id})`,
          ),
        )
        .where(
          and(
            eq(chatColumns.agentId, agentId),
            eq(chatColumns.id, messageId),
            sql`coalesce(greatest(${readState.readThrough}, ${threadRead.readThrough}) < ${chatColumns.createdAt}, true)`,
          ),
        ),
    ),
});

const agentTarget = (id: string) => ({ kind: READ_STATE_TARGET.AGENT, id });

export function markAgentRead(
  db: AccountDatabase,
  agentId: string,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markTargetRead(db, agentTarget(agentId), now), ({ txid }) => txid);
}

export function markAgentSeen(
  db: AccountDatabase,
  agentId: string,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markTargetSeen(db, agentTarget(agentId), now), ({ txid }) => txid);
}

export function markAgentUnread(
  db: AccountDatabase,
  agentId: string,
  through: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markTargetUnread(db, agentTarget(agentId), through), ({ txid }) => txid);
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
