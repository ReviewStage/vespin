import { literalsReadingUnknown } from "@repo/wire";
import { and, eq, sql } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { SANDBOX_PROVIDER, type SandboxProvider } from "../schemas/agent-session-sandbox.js";
import { workspaceSeedTable } from "../schemas/workspace-seed.js";
import { UNKNOWN_SANDBOX_PROVIDER } from "./agent-session-sandboxes.js";

type WorkspaceSeedEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const WorkspaceSeedSchema = Schema.Struct({
  provider: literalsReadingUnknown(
    [...Object.values(SANDBOX_PROVIDER), UNKNOWN_SANDBOX_PROVIDER],
    UNKNOWN_SANDBOX_PROVIDER,
  ),
  baseSnapshotId: Schema.String,
  snapshotId: Schema.String,
  builtAt: Schema.Date,
});

export type WorkspaceSeed = typeof WorkspaceSeedSchema.Type;

export interface BuiltWorkspaceSeed {
  readonly provider: SandboxProvider;
  readonly baseSnapshotId: string;
  readonly snapshotId: string;
  readonly builtAt: Date;
}

const findSeed = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: WorkspaceSeedSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          provider: workspaceSeedTable.provider,
          baseSnapshotId: workspaceSeedTable.baseSnapshotId,
          snapshotId: workspaceSeedTable.snapshotId,
          builtAt: workspaceSeedTable.builtAt,
        })
        .from(workspaceSeedTable)
        .where(eq(workspaceSeedTable.organizationId, organizationId)),
    ),
});

const upsertSeed = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    provider: Schema.Literals(Object.values(SANDBOX_PROVIDER)),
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
          target: workspaceSeedTable.organizationId,
          set: {
            provider: sql`excluded.provider`,
            baseSnapshotId: sql`excluded.base_snapshot_id`,
            snapshotId: sql`excluded.snapshot_id`,
            builtAt: sql`excluded.built_at`,
          },
        }),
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

export function workspaceSeedOf(
  organizationId: string,
): WorkspaceSeedEffect<Option.Option<WorkspaceSeed>> {
  return findSeed(organizationId);
}

export function recordWorkspaceSeed(
  organizationId: string,
  seed: BuiltWorkspaceSeed,
): WorkspaceSeedEffect<void> {
  return upsertSeed({ organizationId, ...seed });
}

export function forgetWorkspaceSeed(
  organizationId: string,
  snapshotId: string,
): WorkspaceSeedEffect<boolean> {
  return Effect.map(deleteSeed({ organizationId, snapshotId }), (rows) => rows.length > 0);
}
