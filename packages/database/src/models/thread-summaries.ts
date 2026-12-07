import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { type InboxThreadSummary, inboxMessage } from "../schemas/inbox-message.js";

const REPLY = alias(inboxMessage, "reply");

const ROOT = alias(inboxMessage, "root");

export const THREAD_SUMMARY = sql<InboxThreadSummary | null>`coalesce(${inboxMessage.threadSummary}, inbox_thread_summary(${inboxMessage.agentId}, ${inboxMessage.chatId}))`;

const keepDueSummaries = SqlSchema.findAll({
  Request: Schema.Struct({ roots: Schema.Int }),
  Result: Schema.Struct({ kept: Schema.Boolean }),
  execute: ({ roots }) =>
    Database.use((db) => {
      const due = queryBuilder
        .selectDistinct({ agentId: REPLY.agentId, root: REPLY.threadRoot })
        .from(REPLY)
        .innerJoin(ROOT, and(eq(ROOT.agentId, REPLY.agentId), eq(ROOT.chatId, REPLY.threadRoot)))
        .where(and(isNotNull(REPLY.threadRoot), isNull(ROOT.threadSummary)))
        .limit(roots)
        .as("due");

      return db
        .select({ kept: sql<boolean>`inbox_thread_summary_keep(${due.agentId}, ${due.root})` })
        .from(due);
    }),
});

export function summarizeThreadRoots(
  roots: number,
): Effect.Effect<number, StoreFailure, DatabaseServices> {
  return Effect.map(keepDueSummaries({ roots }), (rows) => rows.filter((row) => row.kept).length);
}
