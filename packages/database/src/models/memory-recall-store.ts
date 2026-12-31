import { MEMORY_RECALL_WINDOW_DAYS } from "@repo/features/memory-wire";
import { and, eq, gte, inArray, lt, max, sql } from "drizzle-orm";
import { DateTime, Duration, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { memory, memoryRecall } from "../schemas/memory.js";
import { InstantColumnSchema } from "./columns.js";
import type { MemorySource, MemoryStoreEffect } from "./memory-store.js";

export interface MemoryRecallTally {
  readonly recalls30d: number;
  readonly lastRecalledAt: number | null;
}

export const MEMORY_RECALL_PRUNE = { ROWS: 5_000 } as const;

const NEVER_RECALLED: MemoryRecallTally = { recalls30d: 0, lastRecalledAt: null };

const recallWindowOpens = (now: DateTime.DateTime): Date =>
  DateTime.toDate(DateTime.subtractDuration(now, Duration.days(MEMORY_RECALL_WINDOW_DAYS)));

const insertRecalls = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    ids: Schema.Array(Schema.String),
    agentId: Schema.String,
    messageId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db.insert(memoryRecall).select((qb) =>
        qb
          .select({
            organizationId: memory.organizationId,
            memoryId: memory.id,
            agentId: sql<string>`${write.agentId}::uuid`.as("agent_id"),
            messageId: sql<string | null>`${write.messageId}::uuid`.as("message_id"),
            recalledAt: sql<Date>`${write.now.toISOString()}::timestamptz`.as("recalled_at"),
          })
          .from(memory)
          .where(
            and(
              eq(memory.organizationId, write.organizationId),
              inArray(memory.id, [...write.ids]),
            ),
          ),
      ),
    ),
});

const findTallies = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    ids: Schema.Array(Schema.String),
    since: Schema.Date,
  }),
  Result: Schema.Struct({
    memoryId: Schema.String,
    recalls: Schema.Number,
    lastRecalledAt: InstantColumnSchema,
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          memoryId: memoryRecall.memoryId,
          recalls: sql<number>`(count(*) filter (where ${gte(memoryRecall.recalledAt, key.since)}))::int`,
          lastRecalledAt: max(memoryRecall.recalledAt),
        })
        .from(memoryRecall)
        .where(
          and(
            eq(memoryRecall.organizationId, key.organizationId),
            inArray(memoryRecall.memoryId, [...key.ids]),
          ),
        )
        .groupBy(memoryRecall.memoryId),
    ),
});

const deletePrunable = SqlSchema.findAll({
  Request: Schema.Struct({ before: Schema.Date, rows: Schema.Int }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ before, rows }) =>
    Database.use((db) => {
      const newest = db
        .select({ at: max(memoryRecall.recalledAt).as("at") })
        .from(memoryRecall)
        .where(eq(memoryRecall.memoryId, memory.id))
        .as("newest");

      const prunable = db
        .select({ id: memoryRecall.id })
        .from(memory)
        .crossJoinLateral(newest)
        .innerJoin(
          memoryRecall,
          and(
            eq(memoryRecall.memoryId, memory.id),
            lt(memoryRecall.recalledAt, before),
            lt(memoryRecall.recalledAt, newest.at),
          ),
        )
        .limit(rows);

      return db
        .delete(memoryRecall)
        .where(inArray(memoryRecall.id, prunable))
        .returning({ id: memoryRecall.id });
    }),
});

export function logMemoryRecalls(
  organizationId: string,
  memoryIds: readonly string[],
  source: MemorySource,
): MemoryStoreEffect<void> {
  if (memoryIds.length === 0) return Effect.void;

  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    insertRecalls({
      organizationId,
      ids: [...new Set(memoryIds.map((id) => id.toLowerCase()))],
      agentId: source.agentId,
      messageId: source.messageId,
      now,
    }),
  );
}

export function tallyMemoryRecalls(
  organizationId: string,
  memoryIds: readonly string[],
): MemoryStoreEffect<ReadonlyMap<string, MemoryRecallTally>> {
  return Effect.gen(function* () {
    const tallies = new Map(memoryIds.map((id) => [id, NEVER_RECALLED] as const));

    if (memoryIds.length === 0) return tallies;
    const since = recallWindowOpens(yield* DateTime.now);

    const rows = yield* findTallies({ organizationId, ids: memoryIds, since });

    for (const row of rows) {
      tallies.set(row.memoryId, {
        recalls30d: row.recalls,
        lastRecalledAt: row.lastRecalledAt.getTime(),
      });
    }

    return tallies;
  });
}

export function pruneMemoryRecalls(now: Date): MemoryStoreEffect<number> {
  return Effect.map(
    deletePrunable({
      before: recallWindowOpens(DateTime.fromDateUnsafe(now)),
      rows: MEMORY_RECALL_PRUNE.ROWS,
    }),
    (rows) => rows.length,
  );
}
