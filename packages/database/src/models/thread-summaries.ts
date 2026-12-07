import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { type InboxThreadSummary, inboxMessage } from "../schemas/inbox-message.js";

const REPLY = alias(inboxMessage, "reply");

const ROOT = alias(inboxMessage, "root");

export const THREAD_SUMMARY = sql<InboxThreadSummary | null>`coalesce(${inboxMessage.threadSummary}, inbox_thread_summary(${inboxMessage.agentId}, ${inboxMessage.chatId}))`;

const RootSchema = Schema.Struct({ agentId: Schema.String, root: Schema.String });

const findDueRoots = SqlSchema.findAll({
  Request: Schema.Struct({ roots: Schema.Int }),
  Result: RootSchema,
  execute: ({ roots }) =>
    Database.use((db) =>
      db
        .selectDistinct({
          agentId: sql<string>`${REPLY.agentId}`,
          root: sql<string>`${REPLY.threadRoot}`,
        })
        .from(REPLY)
        .innerJoin(ROOT, and(eq(ROOT.agentId, REPLY.agentId), eq(ROOT.chatId, REPLY.threadRoot)))
        .where(and(isNotNull(REPLY.threadRoot), isNull(ROOT.threadSummary)))
        .limit(roots),
    ),
});

const keepRoot = SqlSchema.findAll({
  Request: RootSchema,
  Result: Schema.Struct({ kept: Schema.Boolean }),
  execute: ({ agentId, root }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`select inbox_thread_summary_keep(${agentId}::uuid, ${root}) as kept`,
    ),
});

export function summarizeThreadRoots(
  roots: number,
): Effect.Effect<number, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    let kept = 0;

    for (const due of yield* findDueRoots({ roots })) {
      const [row] = yield* keepRoot(due);

      if (row?.kept === true) kept += 1;
    }

    return kept;
  });
}
