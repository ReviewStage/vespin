/**
 * workspace-drive-repositories.ts -- the repositories each workspace's drive holds, and those its build could not copy, read and written by workspace.
 *
 * A name is lower-cased on its way in, as the drive's folder is named, so a
 * read, a record, and a forget agree however GitHub or a caller spelled it.
 * A repository that landed is held (`workspaceDriveRepositories`), and its
 * record moves to the new build's instant each time it lands again. One a
 * build could not copy is recorded failed with why
 * (`recordWorkspaceDriveFailures`), never over one that landed, and read back
 * by when it failed (`workspaceDriveFailures`), so a launch asks for no
 * build that would only fail the same way again.
 */

import { and, asc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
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
          // Note that a repository that landed stays landed, whatever a later build said of it.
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

/** Each name lower-cased once, as the drive's folder is named. */
function driveNames(repositories: readonly string[]): readonly string[] {
  return [...new Set(repositories.map((repository) => repository.toLowerCase()))];
}

/** The repositories the workspace's drive holds, lower-cased `owner/name`, in name order; none a build could not copy. */
export function workspaceDriveRepositories(
  organizationId: string,
): AgentStoreEffect<readonly string[]> {
  return Effect.map(findRepositories(organizationId), (rows) => rows.map((row) => row.repository));
}

/** Records that a build at `at` landed the repositories on the workspace's drive; one already recorded, landed or failed, takes the new instant and is held. */
export function recordWorkspaceDriveRepositories(
  organizationId: string,
  repositories: readonly string[],
  at: Date,
): AgentStoreEffect<void> {
  const names = driveNames(repositories);

  if (names.length === 0) return Effect.void;

  return upsertRepositories({ organizationId, repositories: names, at });
}

/** A repository a build could not copy onto the drive, lower-cased `owner/name`, and why. */
export interface WorkspaceDriveFailure {
  readonly repository: string;
  readonly failure: string;
}

/** Records that a build at `at` could not copy the repositories, each with why; one the drive holds stays held. */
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

/** The repositories a build of the workspace's drive could not copy at or past `since`, each with why, in name order. */
export function workspaceDriveFailures(
  organizationId: string,
  since: Date,
): AgentStoreEffect<readonly WorkspaceDriveFailure[]> {
  return findFailures({ organizationId, since });
}

/** Forgets the repositories from the workspace's drive, landed or failed; a name it never recorded moves nothing. */
export function forgetWorkspaceDriveRepositories(
  organizationId: string,
  repositories: readonly string[],
): AgentStoreEffect<void> {
  const names = driveNames(repositories);

  if (names.length === 0) return Effect.void;

  return deleteRepositories({ organizationId, repositories: names });
}

/** Every workspace that connects a repository, through an installation or a member's own token, or whose drive a build recorded one on, each once. */
export function workspacesWithRepositories(): AgentStoreEffect<readonly string[]> {
  return Effect.map(findWorkspaces(undefined), (rows) => rows.map((row) => row.organizationId));
}
