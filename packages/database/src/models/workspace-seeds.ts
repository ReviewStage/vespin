import { and, eq, sql } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { workspaceSeedTable } from "../schemas/workspace-seed.js";
import type { SandboxHome } from "./agent-session-sandboxes.js";

type WorkspaceSeedEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const WorkspaceSeedSchema = Schema.Struct({
  provider: Schema.String,
  namespace: Schema.String,
  baseSnapshotId: Schema.String,
  snapshotId: Schema.String,
  builtAt: Schema.Date,
});

export type WorkspaceSeed = typeof WorkspaceSeedSchema.Type;

export interface BuiltWorkspaceSeed {
  readonly provider: string;
  readonly namespace: string;
  readonly baseSnapshotId: string;
  readonly snapshotId: string;
  readonly builtAt: Date;
}

const findSeed = SqlSchema.findOneOption({
  Request: Schema.Struct({
    organizationId: Schema.String,
    provider: Schema.String,
    namespace: Schema.String,
  }),
  Result: WorkspaceSeedSchema,
  execute: ({ organizationId, provider, namespace }) =>
    Database.use((db) =>
      db
        .select({
          provider: workspaceSeedTable.provider,
          namespace: workspaceSeedTable.namespace,
          baseSnapshotId: workspaceSeedTable.baseSnapshotId,
          snapshotId: workspaceSeedTable.snapshotId,
          builtAt: workspaceSeedTable.builtAt,
        })
        .from(workspaceSeedTable)
        .where(
          and(
            eq(workspaceSeedTable.organizationId, organizationId),
            eq(workspaceSeedTable.provider, provider),
            eq(workspaceSeedTable.namespace, namespace),
          ),
        ),
    ),
});

const upsertSeed = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    provider: Schema.NonEmptyString,
    namespace: Schema.String,
    baseSnapshotId: Schema.String,
    snapshotId: Schema.String,
    builtAt: Schema.Date,
  }),
  execute: (seed) =>
    Database.use((db) =>
      db
        .insert(workspaceSeedTable)
        .values(seed)
        .onConflictDoUpdate({
          target: [
            workspaceSeedTable.organizationId,
            workspaceSeedTable.provider,
            workspaceSeedTable.namespace,
          ],
          set: {
            baseSnapshotId: sql`excluded.base_snapshot_id`,
            snapshotId: sql`excluded.snapshot_id`,
            builtAt: sql`excluded.built_at`,
          },
        }),
    ),
});

const findSeeds = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, namespace: Schema.String }),
  Result: WorkspaceSeedSchema,
  execute: ({ organizationId, namespace }) =>
    Database.use((db) =>
      db
        .select({
          provider: workspaceSeedTable.provider,
          namespace: workspaceSeedTable.namespace,
          baseSnapshotId: workspaceSeedTable.baseSnapshotId,
          snapshotId: workspaceSeedTable.snapshotId,
          builtAt: workspaceSeedTable.builtAt,
        })
        .from(workspaceSeedTable)
        .where(
          and(
            eq(workspaceSeedTable.organizationId, organizationId),
            eq(workspaceSeedTable.namespace, namespace),
          ),
        ),
    ),
});

const deleteSeed = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, snapshotId: Schema.String }),
  Result: Schema.Struct({ snapshotId: Schema.String }),
  execute: ({ organizationId, snapshotId }) =>
    Database.use((db) =>
      db
        .delete(workspaceSeedTable)
        .where(
          and(
            eq(workspaceSeedTable.organizationId, organizationId),
            eq(workspaceSeedTable.snapshotId, snapshotId),
          ),
        )
        .returning({ snapshotId: workspaceSeedTable.snapshotId }),
    ),
});

const WorkspaceSeedRowSchema = Schema.Struct({
  organizationId: Schema.String,
  ...WorkspaceSeedSchema.fields,
});

export type WorkspaceSeedRow = typeof WorkspaceSeedRowSchema.Type;

const findSeedsForHome = SqlSchema.findAll({
  Request: Schema.Struct({ provider: Schema.String, namespace: Schema.String }),
  Result: WorkspaceSeedRowSchema,
  execute: ({ provider, namespace }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: workspaceSeedTable.organizationId,
          provider: workspaceSeedTable.provider,
          namespace: workspaceSeedTable.namespace,
          baseSnapshotId: workspaceSeedTable.baseSnapshotId,
          snapshotId: workspaceSeedTable.snapshotId,
          builtAt: workspaceSeedTable.builtAt,
        })
        .from(workspaceSeedTable)
        .where(
          and(
            eq(workspaceSeedTable.provider, provider),
            eq(workspaceSeedTable.namespace, namespace),
          ),
        ),
    ),
});

export function workspaceSeedOf(
  organizationId: string,
  home: SandboxHome,
): WorkspaceSeedEffect<Option.Option<WorkspaceSeed>> {
  return findSeed({ organizationId, ...home });
}

export function workspaceSeedsIn(
  organizationId: string,
  namespace: string,
): WorkspaceSeedEffect<readonly WorkspaceSeed[]> {
  return findSeeds({ organizationId, namespace });
}

export function recordWorkspaceSeed(
  organizationId: string,
  seed: BuiltWorkspaceSeed,
): WorkspaceSeedEffect<void> {
  return upsertSeed({ organizationId, ...seed });
}

export function workspaceSeedsForHome(
  home: SandboxHome,
): WorkspaceSeedEffect<readonly WorkspaceSeedRow[]> {
  return findSeedsForHome(home);
}

export function forgetWorkspaceSeed(
  organizationId: string,
  snapshotId: string,
): WorkspaceSeedEffect<boolean> {
  return Effect.map(deleteSeed({ organizationId, snapshotId }), (rows) => rows.length > 0);
}
