import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { sandboxReleaseTombstoneTable } from "../schemas/sandbox-release-tombstone.js";

type TombstoneEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const TombstoneSchema = Schema.Struct({
  id: Schema.String,
  provider: Schema.String,
  namespace: Schema.String,
  instanceId: Schema.NullOr(Schema.String),
  snapshotId: Schema.NullOr(Schema.String),
  sessionId: Schema.NullOr(Schema.String),
});

export type SandboxReleaseTombstone = typeof TombstoneSchema.Type;

export interface SandboxReleaseReach {
  readonly namespace: string;
  readonly providers: readonly string[];
}

const findDue = SqlSchema.findAll({
  Request: Schema.Struct({
    namespace: Schema.String,
    providers: Schema.Array(Schema.String),
    dueBy: Schema.Date,
    limit: Schema.Int,
  }),
  Result: TombstoneSchema,
  execute: ({ namespace, providers, dueBy, limit }) =>
    Database.use((db) =>
      db
        .select({
          id: sandboxReleaseTombstoneTable.id,
          provider: sandboxReleaseTombstoneTable.provider,
          namespace: sandboxReleaseTombstoneTable.namespace,
          instanceId: sandboxReleaseTombstoneTable.instanceId,
          snapshotId: sandboxReleaseTombstoneTable.snapshotId,
          sessionId: sandboxReleaseTombstoneTable.sessionId,
        })
        .from(sandboxReleaseTombstoneTable)
        .where(
          and(
            eq(sandboxReleaseTombstoneTable.namespace, namespace),
            inArray(sandboxReleaseTombstoneTable.provider, [...providers]),
            lte(sandboxReleaseTombstoneTable.dueAt, dueBy),
          ),
        )
        .orderBy(asc(sandboxReleaseTombstoneTable.dueAt))
        .limit(limit),
    ),
});

const insertSnapshotTombstone = SqlSchema.void({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    snapshotId: Schema.String,
    dueAt: Schema.Date,
  }),
  execute: (tombstone) =>
    Database.use((db) => db.insert(sandboxReleaseTombstoneTable).values(tombstone)),
});

const insertLeftBehind = SqlSchema.void({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    instanceId: Schema.String,
    dueAt: Schema.optionalKey(Schema.Date),
  }),
  execute: (tombstone) =>
    Database.use((db) => db.insert(sandboxReleaseTombstoneTable).values(tombstone)),
});

const deleteLeftBehind = SqlSchema.void({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    instanceId: Schema.String,
  }),
  execute: ({ provider, namespace, instanceId }) =>
    Database.use((db) =>
      db
        .delete(sandboxReleaseTombstoneTable)
        .where(
          and(
            eq(sandboxReleaseTombstoneTable.provider, provider),
            eq(sandboxReleaseTombstoneTable.namespace, namespace),
            eq(sandboxReleaseTombstoneTable.instanceId, instanceId),
          ),
        ),
    ),
});

const deleteTombstone = SqlSchema.void({
  Request: Schema.String,
  execute: (id) =>
    Database.use((db) =>
      db.delete(sandboxReleaseTombstoneTable).where(eq(sandboxReleaseTombstoneTable.id, id)),
    ),
});

const updateDue = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, dueAt: Schema.Date }),
  execute: ({ id, dueAt }) =>
    Database.use((db) =>
      db
        .update(sandboxReleaseTombstoneTable)
        .set({ dueAt })
        .where(eq(sandboxReleaseTombstoneTable.id, id)),
    ),
});

export function dueSandboxReleaseTombstones(
  reach: SandboxReleaseReach,
  dueBy: Date,
  limit: number,
): TombstoneEffect<readonly SandboxReleaseTombstone[]> {
  return reach.providers.length === 0 ? Effect.succeed([]) : findDue({ ...reach, dueBy, limit });
}

export interface DeferredSnapshotRelease {
  readonly provider: string;
  readonly namespace: string;
  readonly snapshotId: string;
  readonly dueAt: Date;
}

export function deferSnapshotRelease(release: DeferredSnapshotRelease): TombstoneEffect<void> {
  return insertSnapshotTombstone(release);
}

type SandboxHome = Pick<SandboxReleaseTombstone, "provider" | "namespace">;

export function recordSandboxLeftBehind(
  home: SandboxHome,
  instanceId: string,
): TombstoneEffect<void> {
  return insertLeftBehind({ ...home, instanceId });
}

export function recordSandboxReleaseDue(
  home: SandboxHome,
  instanceId: string,
  dueAt: Date,
): TombstoneEffect<void> {
  return insertLeftBehind({ ...home, instanceId, dueAt });
}

export function dropSandboxReleaseDue(
  home: SandboxHome,
  instanceId: string,
): TombstoneEffect<void> {
  return deleteLeftBehind({ ...home, instanceId });
}

export function dropSandboxReleaseTombstone(id: string): TombstoneEffect<void> {
  return deleteTombstone(id);
}

export function deferSandboxReleaseTombstone(id: string, dueAt: Date): TombstoneEffect<void> {
  return updateDue({ id, dueAt });
}
