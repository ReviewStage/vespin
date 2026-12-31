import { CLOUD_SETUP_SCRIPT } from "@repo/features/workspace-sandbox-setup-wire";
import { and, eq, lte } from "drizzle-orm";
import { type Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { WorkspaceDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { workspaceSandboxScriptRun as run } from "../schemas/workspace-sandbox-script-run.js";
import { InstantColumnSchema } from "./columns.js";
import { repositoryIdNamed, resolvedRepositoryId } from "./repository-ids.js";
import { agentVisibleTo } from "./workspace-store.js";

const ScriptSchema = Schema.Literals(Object.values(CLOUD_SETUP_SCRIPT));

const RunWriteSchema = Schema.Struct({
  organizationId: Schema.String,
  script: ScriptSchema,
  repository: Schema.NullOr(Schema.String),
  agentId: Schema.String,
  exitCode: Schema.Int,
  ranAt: Schema.Date,
});

export type WorkspaceScriptRunWrite = typeof RunWriteSchema.Type;

const RunAgentSchema = Schema.Struct({
  id: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  title: Schema.NullOr(Schema.String),
  model: Schema.String,
  automationOrigin: Schema.NullOr(Schema.Struct({ name: Schema.String })),
});

const RunSchema = Schema.Struct({
  script: ScriptSchema,
  repository: Schema.NullOr(Schema.String),
  exitCode: Schema.Int,
  ranAt: InstantColumnSchema,
  agent: RunAgentSchema,
});

export type WorkspaceScriptRun = typeof RunSchema.Type;

const upsertRun = SqlSchema.void({
  Request: RunWriteSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(run)
        .values({
          ...write,
          repository: write.repository?.toLowerCase() ?? null,
          repositoryId: repositoryIdNamed(write.repository),
        })
        .onConflictDoUpdate({
          target: [run.organizationId, run.script, run.repository],
          set: {
            repositoryId: resolvedRepositoryId(run.repositoryId),
            agentId: write.agentId,
            exitCode: write.exitCode,
            ranAt: write.ranAt,
          },
          setWhere: lte(run.ranAt, write.ranAt),
        }),
    ),
});

const findRuns = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, readerId: Schema.String }),
  Result: RunSchema,
  execute: ({ organizationId, readerId }) =>
    Database.use((db) =>
      db
        .select({
          script: run.script,
          repository: run.repository,
          exitCode: run.exitCode,
          ranAt: run.ranAt,
          agent: {
            id: agentTable.id,
            taskId: agentTable.taskId,
            title: agentTable.title,
            model: agentTable.model,
            automationOrigin: agentTable.automationOrigin,
          },
        })
        .from(run)
        .innerJoin(
          agentTable,
          and(
            eq(agentTable.id, run.agentId),
            eq(agentTable.organizationId, run.organizationId),
            agentVisibleTo(readerId),
          ),
        )
        .where(eq(run.organizationId, organizationId)),
    ),
});

export function recordScriptRun(
  write: WorkspaceScriptRunWrite,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return upsertRun(write);
}

export function listScriptRuns(
  db: WorkspaceDatabase,
): Effect.Effect<readonly WorkspaceScriptRun[], StoreFailure, DatabaseServices> {
  return findRuns({ organizationId: db.workspace.id, readerId: db.userId });
}
