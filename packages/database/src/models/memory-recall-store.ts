import { MEMORY_RECALL_WINDOW_DAYS } from "@repo/features/memory-wire";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, inTransaction } from "../core/query.js";
import { memory } from "../schemas/memory.js";
import { InstantColumnSchema, MemoryRecallCountsColumnSchema } from "./columns.js";
import type { MemoryStoreEffect } from "./memory-store.js";

export interface MemoryRecallTally {
  readonly recalls30d: number;
  readonly lastRecalledAt: number | null;
}

const NEVER_RECALLED: MemoryRecallTally = { recalls30d: 0, lastRecalledAt: null };

function dayBeforeWindow(now: DateTime.DateTime): string {
  return DateTime.formatIsoDateUtc(DateTime.subtract(now, { days: MEMORY_RECALL_WINDOW_DAYS }));
}

export function recallsAfterDayOf(since: Date): SQL<number> {
  const day = DateTime.formatIsoDateUtc(DateTime.fromDateUnsafe(since));

  return sql<number>`(select coalesce(sum(counted.value::int), 0)::int from jsonb_each_text(${memory.recallCounts}) as counted where counted.key > ${day}::text)`;
}

const lockInOrder = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    ids: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({ id: memory.id })
        .from(memory)
        .where(and(eq(memory.organizationId, key.organizationId), inArray(memory.id, [...key.ids])))
        .orderBy(memory.id)
        .for("no key update"),
    ),
});

const countRecalls = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    ids: Schema.Array(Schema.String),
    now: Schema.Date,
    today: Schema.String,
    dropThrough: Schema.String,
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(memory)
        .set({
          lastRecalledAt: sql`greatest(${memory.lastRecalledAt}, ${write.now.toISOString()}::timestamptz)`,
          recallCounts: sql`coalesce((select jsonb_object_agg(counted.key, counted.value) from jsonb_each(${memory.recallCounts}) as counted where counted.key > ${write.dropThrough}::text), '{}'::jsonb) || jsonb_build_object(${write.today}::text, coalesce((${memory.recallCounts} ->> ${write.today}::text)::int, 0) + 1)`,
        })
        .where(
          and(eq(memory.organizationId, write.organizationId), inArray(memory.id, [...write.ids])),
        ),
    ),
});

const findRecalls = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    ids: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({
    memoryId: Schema.String,
    lastRecalledAt: Schema.NullOr(InstantColumnSchema),
    recallCounts: Schema.NullOr(MemoryRecallCountsColumnSchema),
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          memoryId: memory.id,
          lastRecalledAt: memory.lastRecalledAt,
          recallCounts: memory.recallCounts,
        })
        .from(memory)
        .where(
          and(eq(memory.organizationId, key.organizationId), inArray(memory.id, [...key.ids])),
        ),
    ),
});

export function logMemoryRecalls(
  organizationId: string,
  memoryIds: readonly string[],
): MemoryStoreEffect<void> {
  if (memoryIds.length === 0) return Effect.void;

  return inTransaction(
    Effect.gen(function* () {
      const now = yield* DateTime.now;
      const locked = yield* lockInOrder({ organizationId, ids: memoryIds });

      if (locked.length === 0) return;

      yield* countRecalls({
        organizationId,
        ids: locked.map((row) => row.id),
        now: DateTime.toDate(now),
        today: DateTime.formatIsoDateUtc(now),
        dropThrough: dayBeforeWindow(now),
      });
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
    const before = dayBeforeWindow(yield* DateTime.now);
    const rows = yield* findRecalls({ organizationId, ids: memoryIds });

    for (const row of rows) {
      tallies.set(row.memoryId, {
        recalls30d: Object.entries(row.recallCounts ?? {}).reduce(
          (sum, [day, recalls]) => (day > before ? sum + recalls : sum),
          0,
        ),
        lastRecalledAt: row.lastRecalledAt === null ? null : row.lastRecalledAt.getTime(),
      });
    }

    return tallies;
  });
}
