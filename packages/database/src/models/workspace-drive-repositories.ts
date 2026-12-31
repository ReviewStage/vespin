import { and, asc, eq, exists, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { union } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { turns } from "../schemas/storage.js";
import { workspaceDriveRepository } from "../schemas/workspace-drive-repository.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { repositoryIdNamed, resolvedRepositoryId } from "./repository-ids.js";

const HomeSchema = Schema.Struct({ provider: Schema.String, namespace: Schema.String });

const OwnerSchema = Schema.Struct({ organizationId: Schema.String, home: HomeSchema });

const RepositoriesRequestSchema = Schema.Struct({
  ...OwnerSchema.fields,
  repositories: Schema.Array(Schema.String),
});

export interface WorkspaceDriveHome {
  readonly provider: string;
  readonly namespace: string;
}

const ownedBy = (organizationId: string, home: WorkspaceDriveHome) =>
  and(
    eq(workspaceDriveRepository.organizationId, organizationId),
    eq(workspaceDriveRepository.provider, home.provider),
    eq(workspaceDriveRepository.namespace, home.namespace),
  );

const KEY = [
  workspaceDriveRepository.organizationId,
  workspaceDriveRepository.provider,
  workspaceDriveRepository.namespace,
  workspaceDriveRepository.repository,
];

const findRepositories = SqlSchema.findAll({
  Request: OwnerSchema,
  Result: Schema.Struct({ repository: Schema.String }),
  execute: ({ organizationId, home }) =>
    Database.use((db) =>
      db
        .select({ repository: workspaceDriveRepository.repository })
        .from(workspaceDriveRepository)
        .where(and(ownedBy(organizationId, home), isNull(workspaceDriveRepository.failure)))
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
  Request: Schema.Struct({ ...OwnerSchema.fields, since: Schema.Date }),
  Result: Schema.Struct({ repository: Schema.String, failure: Schema.String }),
  execute: ({ organizationId, home, since }) =>
    Database.use((db) =>
      db
        .select({
          repository: workspaceDriveRepository.repository,
          failure: sql<string>`${workspaceDriveRepository.failure}`,
        })
        .from(workspaceDriveRepository)
        .where(
          and(
            ownedBy(organizationId, home),
            isNotNull(workspaceDriveRepository.failure),
            gte(workspaceDriveRepository.addedAt, since),
          ),
        )
        .orderBy(asc(workspaceDriveRepository.repository)),
    ),
});

const findActiveWorkspaces = SqlSchema.findAll({
  Request: Schema.Struct({ since: Schema.Date }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ since }) =>
    Database.use((db) => {
      const connected = union(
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
          .select({ organizationId: workspaceRepository.organizationId })
          .from(workspaceRepository)
          .where(isNotNull(workspaceRepository.tokenAddedAt)),
      ).as("connected");

      return db
        .select({ organizationId: connected.organizationId })
        .from(connected)
        .where(
          exists(
            db
              .select({ id: turns.id })
              .from(agentTable)
              .innerJoin(turns, eq(turns.conversationId, agentTable.conversationId))
              .where(
                and(
                  eq(agentTable.organizationId, connected.organizationId),
                  gte(turns.queuedAt, since),
                ),
              ),
          ),
        );
    }),
});

const upsertRepositories = SqlSchema.void({
  Request: Schema.Struct({ ...RepositoriesRequestSchema.fields, at: Schema.Date }),
  execute: ({ organizationId, home, repositories, at }) =>
    Database.use((db) =>
      db
        .insert(workspaceDriveRepository)
        .values(
          repositories.map((repository) => ({
            organizationId,
            ...home,
            repository,
            repositoryId: repositoryIdNamed(repository),
            addedAt: at,
          })),
        )
        .onConflictDoUpdate({
          target: KEY,
          set: {
            repositoryId: resolvedRepositoryId(workspaceDriveRepository.repositoryId),
            addedAt: sql`excluded.added_at`,
            failure: null,
          },
        }),
    ),
});

const upsertFailures = SqlSchema.void({
  Request: Schema.Struct({
    ...OwnerSchema.fields,
    failures: Schema.Array(Schema.Struct({ repository: Schema.String, failure: Schema.String })),
    at: Schema.Date,
  }),
  execute: ({ organizationId, home, failures, at }) =>
    Database.use((db) =>
      db
        .insert(workspaceDriveRepository)
        .values(
          failures.map(({ repository, failure }) => ({
            organizationId,
            ...home,
            repository,
            repositoryId: repositoryIdNamed(repository),
            addedAt: at,
            failure,
          })),
        )
        .onConflictDoUpdate({
          target: KEY,
          set: {
            repositoryId: resolvedRepositoryId(workspaceDriveRepository.repositoryId),
            addedAt: sql`excluded.added_at`,
            failure: sql`excluded.failure`,
          },
          setWhere: isNotNull(workspaceDriveRepository.failure),
        }),
    ),
});

const deleteRepositories = SqlSchema.void({
  Request: RepositoriesRequestSchema,
  execute: ({ organizationId, home, repositories }) =>
    Database.use((db) =>
      db
        .delete(workspaceDriveRepository)
        .where(
          and(
            ownedBy(organizationId, home),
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
  home: WorkspaceDriveHome,
): AgentStoreEffect<readonly string[]> {
  return Effect.map(findRepositories({ organizationId, home }), (rows) =>
    rows.map((row) => row.repository),
  );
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
  home: WorkspaceDriveHome,
  repositories: readonly string[],
  at: Date,
): AgentStoreEffect<void> {
  const names = driveNames(repositories);

  if (names.length === 0) return Effect.void;

  return upsertRepositories({ organizationId, home, repositories: names, at });
}

export interface WorkspaceDriveFailure {
  readonly repository: string;
  readonly failure: string;
}

export function recordWorkspaceDriveFailures(
  organizationId: string,
  home: WorkspaceDriveHome,
  failures: readonly WorkspaceDriveFailure[],
  at: Date,
): AgentStoreEffect<void> {
  const byName = new Map(
    failures.map(({ repository, failure }) => [repository.toLowerCase(), failure]),
  );

  if (byName.size === 0) return Effect.void;

  return upsertFailures({
    organizationId,
    home,
    failures: [...byName].map(([repository, failure]) => ({ repository, failure })),
    at,
  });
}

export function workspaceDriveFailures(
  organizationId: string,
  home: WorkspaceDriveHome,
  since: Date,
): AgentStoreEffect<readonly WorkspaceDriveFailure[]> {
  return findFailures({ organizationId, home, since });
}

export function forgetWorkspaceDriveRepositories(
  organizationId: string,
  home: WorkspaceDriveHome,
  repositories: readonly string[],
): AgentStoreEffect<void> {
  const names = driveNames(repositories);

  if (names.length === 0) return Effect.void;

  return deleteRepositories({ organizationId, home, repositories: names });
}

export function activeWorkspacesWithRepositories(since: Date): AgentStoreEffect<readonly string[]> {
  return Effect.map(findActiveWorkspaces({ since }), (rows) =>
    rows.map((row) => row.organizationId),
  );
}
