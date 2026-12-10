import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { union } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { workspaceDriveRepository } from "../schemas/workspace-drive-repository.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import type { AgentStoreEffect } from "./agent-store.js";

const RepositoriesRequestSchema = Schema.Struct({
  organizationId: Schema.String,
  repositories: Schema.Array(Schema.String),
});

const findRepositories = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ repository: Schema.String }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ repository: workspaceDriveRepository.repository })
        .from(workspaceDriveRepository)
        .where(
          and(
            eq(workspaceDriveRepository.organizationId, organizationId),
            isNull(workspaceDriveRepository.failure),
          ),
        )
        .orderBy(asc(workspaceDriveRepository.repository)),
    ),
});

const findStale = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, before: Schema.Date }),
  Result: Schema.Struct({ repository: Schema.String }),
  execute: ({ organizationId, before }) =>
    Database.use((db) =>
      db
        .select({ repository: workspaceDriveRepository.repository })
        .from(workspaceDriveRepository)
        .where(
          and(
            eq(workspaceDriveRepository.organizationId, organizationId),
            isNull(workspaceDriveRepository.failure),
            lt(workspaceDriveRepository.addedAt, before),
          ),
        )
        .orderBy(asc(workspaceDriveRepository.repository)),
    ),
});

const findFailures = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, since: Schema.Date }),
  Result: Schema.Struct({ repository: Schema.String, failure: Schema.String }),
  execute: ({ organizationId, since }) =>
    Database.use((db) =>
      db
        .select({
          repository: workspaceDriveRepository.repository,
          failure: sql<string>`${workspaceDriveRepository.failure}`,
        })
        .from(workspaceDriveRepository)
        .where(
          and(
            eq(workspaceDriveRepository.organizationId, organizationId),
            isNotNull(workspaceDriveRepository.failure),
            gte(workspaceDriveRepository.addedAt, since),
          ),
        )
        .orderBy(asc(workspaceDriveRepository.repository)),
    ),
});

const findWorkspaces = SqlSchema.findAll({
  Request: Schema.Void,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: () =>
    Database.use((db) =>
      union(
        db
          .select({ organizationId: workspaceDriveRepository.organizationId })
          .from(workspaceDriveRepository),
        db
          .select({
            organizationId: sql<string>`${githubInstallation.organizationId}`.as("organization_id"),
          })
          .from(githubInstallation)
          .where(isNotNull(githubInstallation.organizationId)),
        db
          .select({ organizationId: workspaceTokenRepository.organizationId })
          .from(workspaceTokenRepository),
      ),
    ),
});

const upsertRepositories = SqlSchema.void({
  Request: Schema.Struct({ ...RepositoriesRequestSchema.fields, at: Schema.Date }),
  execute: ({ organizationId, repositories, at }) =>
    Database.use((db) =>
      db
        .insert(workspaceDriveRepository)
        .values(repositories.map((repository) => ({ organizationId, repository, addedAt: at })))
        .onConflictDoUpdate({
          target: [workspaceDriveRepository.organizationId, workspaceDriveRepository.repository],
          set: { addedAt: sql`excluded.added_at`, failure: null },
        }),
    ),
});

const upsertFailures = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    failures: Schema.Array(Schema.Struct({ repository: Schema.String, failure: Schema.String })),
    at: Schema.Date,
  }),
  execute: ({ organizationId, failures, at }) =>
    Database.use((db) =>
      db
        .insert(workspaceDriveRepository)
        .values(
          failures.map(({ repository, failure }) => ({
            organizationId,
            repository,
            addedAt: at,
            failure,
          })),
        )
        .onConflictDoUpdate({
          target: [workspaceDriveRepository.organizationId, workspaceDriveRepository.repository],
          set: { addedAt: sql`excluded.added_at`, failure: sql`excluded.failure` },
          setWhere: isNotNull(workspaceDriveRepository.failure),
        }),
    ),
});

const deleteRepositories = SqlSchema.void({
  Request: RepositoriesRequestSchema,
  execute: ({ organizationId, repositories }) =>
    Database.use((db) =>
      db
        .delete(workspaceDriveRepository)
        .where(
          and(
            eq(workspaceDriveRepository.organizationId, organizationId),
            inArray(workspaceDriveRepository.repository, [...repositories]),
          ),
        ),
    ),
});

function driveNames(repositories: readonly string[]): readonly string[] {
  return [...new Set(repositories.map((repository) => repository.toLowerCase()))];
}

export function workspaceDriveRepositories(
  organizationId: string,
): AgentStoreEffect<readonly string[]> {
  return Effect.map(findRepositories(organizationId), (rows) => rows.map((row) => row.repository));
}

export function staleWorkspaceDriveRepositories(
  organizationId: string,
  before: Date,
): AgentStoreEffect<readonly string[]> {
  return Effect.map(findStale({ organizationId, before }), (rows) =>
    rows.map((row) => row.repository),
  );
}

export function recordWorkspaceDriveRepositories(
  organizationId: string,
  repositories: readonly string[],
  at: Date,
): AgentStoreEffect<void> {
  const names = driveNames(repositories);

  if (names.length === 0) return Effect.void;

  return upsertRepositories({ organizationId, repositories: names, at });
}

export interface WorkspaceDriveFailure {
  readonly repository: string;
  readonly failure: string;
}

export function recordWorkspaceDriveFailures(
  organizationId: string,
  failures: readonly WorkspaceDriveFailure[],
  at: Date,
): AgentStoreEffect<void> {
  const byName = new Map(
    failures.map(({ repository, failure }) => [repository.toLowerCase(), failure]),
  );

  if (byName.size === 0) return Effect.void;

  return upsertFailures({
    organizationId,
    failures: [...byName].map(([repository, failure]) => ({ repository, failure })),
    at,
  });
}

export function workspaceDriveFailures(
  organizationId: string,
  since: Date,
): AgentStoreEffect<readonly WorkspaceDriveFailure[]> {
  return findFailures({ organizationId, since });
}

export function forgetWorkspaceDriveRepositories(
  organizationId: string,
  repositories: readonly string[],
): AgentStoreEffect<void> {
  const names = driveNames(repositories);

  if (names.length === 0) return Effect.void;

  return deleteRepositories({ organizationId, repositories: names });
}

export function workspacesWithRepositories(): AgentStoreEffect<readonly string[]> {
  return Effect.map(findWorkspaces(undefined), (rows) => rows.map((row) => row.organizationId));
}
