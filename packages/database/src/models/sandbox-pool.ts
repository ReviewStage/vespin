import { and, asc, eq, isNotNull, isNull, lt, ne, notExists, or, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  type StoreFailure,
} from "../core/query.js";
import { baseSnapshotTable } from "../schemas/base-snapshot.js";
import { sandboxPoolTable } from "../schemas/sandbox-pool.js";
import { workspaceSeedTable } from "../schemas/workspace-seed.js";

type PoolEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PoolSchema = Schema.Struct({
  provider: Schema.String,
  namespace: Schema.String,
  snapshotId: Schema.String,
});

export type SandboxPool = typeof PoolSchema.Type;

type SandboxPoolHome = Omit<SandboxPool, "snapshotId">;

const inHome = ({ provider, namespace }: SandboxPoolHome) =>
  and(eq(sandboxPoolTable.provider, provider), eq(sandboxPoolTable.namespace, namespace));

const inPool = (pool: SandboxPool) =>
  and(inHome(pool), eq(sandboxPoolTable.snapshotId, pool.snapshotId));

const claimOne = SqlSchema.findOneOption({
  Request: PoolSchema,
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: (pool) =>
    Database.use((db) =>
      db
        .delete(sandboxPoolTable)
        .where(
          eq(
            sandboxPoolTable.id,
            db
              .select({ id: sandboxPoolTable.id })
              .from(sandboxPoolTable)
              .where(and(inPool(pool), isNotNull(sandboxPoolTable.sandboxName)))
              .orderBy(asc(sandboxPoolTable.createdAt))
              .limit(1)
              .for("update", { skipLocked: true }),
          ),
        )
        .returning({ sandboxName: sandboxPoolTable.sandboxName }),
    ),
});

const countPool = SqlSchema.findAll({
  Request: PoolSchema,
  Result: Schema.Struct({ count: Schema.Number }),
  execute: (pool) =>
    Database.use((db) =>
      db.select({ count: sql<number>`count(*)::int` }).from(sandboxPoolTable).where(inPool(pool)),
    ),
});

const insertBuilding = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PoolSchema.fields, createdAt: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db.insert(sandboxPoolTable).values(row).returning({ id: sandboxPoolTable.id }),
    ),
});

const insertReady = SqlSchema.void({
  Request: Schema.Struct({
    ...PoolSchema.fields,
    sandboxName: Schema.String,
    createdAt: Schema.Date,
  }),
  execute: (row) => Database.use((db) => db.insert(sandboxPoolTable).values(row)),
});

const markReady = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String, sandboxName: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, sandboxName }) =>
    Database.use((db) =>
      db
        .update(sandboxPoolTable)
        .set({ sandboxName })
        .where(eq(sandboxPoolTable.id, id))
        .returning({ id: sandboxPoolTable.id }),
    ),
});

const deleteOne = SqlSchema.void({
  Request: Schema.String,
  execute: (id) =>
    Database.use((db) => db.delete(sandboxPoolTable).where(eq(sandboxPoolTable.id, id))),
});

const ofNoBase = (db: DatabaseClient) =>
  notExists(
    db
      .select({ snapshotId: baseSnapshotTable.snapshotId })
      .from(baseSnapshotTable)
      .where(
        and(
          eq(baseSnapshotTable.provider, sandboxPoolTable.provider),
          eq(baseSnapshotTable.snapshotId, sandboxPoolTable.snapshotId),
        ),
      ),
  );

const deleteStale = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    baseSnapshotId: Schema.UndefinedOr(Schema.String),
    buildingBefore: Schema.Date,
    seededBefore: Schema.Date,
  }),
  Result: Schema.Struct({ sandboxName: Schema.NullOr(Schema.String) }),
  execute: ({ baseSnapshotId, buildingBefore, seededBefore, ...home }) =>
    Database.use((db) =>
      db
        .delete(sandboxPoolTable)
        .where(
          and(
            inHome(home),
            or(
              and(
                isNull(sandboxPoolTable.sandboxName),
                lt(sandboxPoolTable.createdAt, buildingBefore),
              ),
              and(
                isNotNull(sandboxPoolTable.sandboxName),
                baseSnapshotId === undefined
                  ? ofNoBase(db)
                  : ne(sandboxPoolTable.snapshotId, baseSnapshotId),
                or(
                  lt(sandboxPoolTable.createdAt, seededBefore),
                  notExists(
                    db
                      .select({ snapshotId: workspaceSeedTable.snapshotId })
                      .from(workspaceSeedTable)
                      .where(
                        and(
                          eq(workspaceSeedTable.provider, sandboxPoolTable.provider),
                          eq(workspaceSeedTable.namespace, sandboxPoolTable.namespace),
                          eq(workspaceSeedTable.snapshotId, sandboxPoolTable.snapshotId),
                        ),
                      ),
                  ),
                ),
              ),
            ),
          ),
        )
        .returning({ sandboxName: sandboxPoolTable.sandboxName }),
    ),
});

export function claimSandboxInPool(pool: SandboxPool): PoolEffect<Option.Option<string>> {
  return Effect.map(
    claimOne(pool),
    Option.map(({ sandboxName }) => sandboxName),
  );
}

export function beginSandboxInPool(
  pool: SandboxPool,
  size: number,
  now: Date,
): PoolEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const [held] = yield* countPool(pool);

    if (held !== undefined && held.count >= size) return Option.none();

    return Option.map(yield* insertBuilding({ ...pool, createdAt: now }), ({ id }) => id);
  });
}

export function readySandboxInPool(id: string, sandboxName: string): PoolEffect<boolean> {
  return Effect.map(markReady({ id, sandboxName }), Option.isSome);
}

export function returnSandboxToPool(
  pool: SandboxPool,
  sandboxName: string,
  now: Date,
): PoolEffect<void> {
  return insertReady({ ...pool, sandboxName, createdAt: now });
}

export function dropSandboxInPool(id: string): PoolEffect<void> {
  return deleteOne(id);
}

export function dropStaleSandboxesInPool(
  home: SandboxPoolHome,
  stale: {
    readonly baseSnapshotId: string | undefined;
    readonly buildingBefore: Date;
    readonly seededBefore: Date;
  },
): PoolEffect<readonly (string | null)[]> {
  return Effect.map(deleteStale({ ...home, ...stale }), (rows) =>
    rows.map(({ sandboxName }) => sandboxName),
  );
}
