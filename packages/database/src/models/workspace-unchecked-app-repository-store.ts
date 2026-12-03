import { and, asc, desc, eq, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { organization } from "../schemas/auth.js";
import { workspaceUncheckedAppRepository } from "../schemas/workspace-unchecked-app-repository.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect } from "./task-store.js";
import { workspaceReachableBy } from "./workspace-store.js";

/**
 * workspace-unchecked-app-repository-store.ts -- the repositories a workspace's GitHub App installation reaches that a member unchecked, read and written for `/api/github/app-repositories` and read by every reach through the App.
 *
 * A member's read and write are keyed by the account asking and the
 * workspace, and touch a row only where the account is a member of that
 * workspace, so no account reads or changes another workspace's. Who may
 * check or uncheck is the caller's to decide. A repository is one however
 * its name's letters are cased, as GitHub's names are: unchecking one
 * already unchecked keeps the first row, and checking one that stands
 * checked moves nothing.
 *
 * The reach's own read (`uncheckedAppRepositoryNames`) names no account, as
 * the installations a workspace links are read for a reach, since an
 * automation reaches a repository as no member; it answers names alone, to
 * the service, never to a client.
 */

const RowSchema = Schema.Struct({
  repository: Schema.String,
  uncheckedByUserId: Schema.NullOr(Schema.String),
  uncheckedAt: InstantColumnSchema,
});

/** One repository unchecked in the workspace, as its row holds it. */
export interface WorkspaceUncheckedAppRepositoryRow {
  readonly repository: string;
  /** Who unchecked it; null once that account is deleted. */
  readonly uncheckedByUserId: string | null;
  /** Epoch milliseconds. */
  readonly uncheckedAt: number;
}

/** The row naming the repository however its letters are cased, since GitHub's names ignore case. */
function namedRepository(repository: string): SQL {
  return sql`lower(${workspaceUncheckedAppRepository.repository}) = lower(${repository})`;
}

const PlaceSchema = Schema.Struct({ userId: Schema.String, organizationId: Schema.String });

const KeySchema = Schema.Struct({ ...PlaceSchema.fields, repository: Schema.String });

const findRows = SqlSchema.findAll({
  Request: PlaceSchema,
  Result: RowSchema,
  execute: (place) =>
    Database.use((db) =>
      db
        .select({
          repository: workspaceUncheckedAppRepository.repository,
          uncheckedByUserId: workspaceUncheckedAppRepository.uncheckedByUserId,
          uncheckedAt: workspaceUncheckedAppRepository.uncheckedAt,
        })
        .from(workspaceUncheckedAppRepository)
        .where(
          and(
            eq(workspaceUncheckedAppRepository.organizationId, place.organizationId),
            workspaceReachableBy(place.userId, workspaceUncheckedAppRepository.organizationId),
          ),
        )
        .orderBy(
          desc(workspaceUncheckedAppRepository.uncheckedAt),
          asc(workspaceUncheckedAppRepository.repository),
        ),
    ),
});

const findNames = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String }),
  Result: Schema.Struct({ repository: Schema.String }),
  execute: ({ organizationId }) =>
    Database.use((db) =>
      db
        .select({ repository: workspaceUncheckedAppRepository.repository })
        .from(workspaceUncheckedAppRepository)
        .where(eq(workspaceUncheckedAppRepository.organizationId, organizationId)),
    ),
});

const insertRow = SqlSchema.void({
  Request: Schema.Struct({ ...KeySchema.fields, now: Schema.Date }),
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(workspaceUncheckedAppRepository)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: organization.id,
              repository: sql<string>`${write.repository}`.as("repository"),
              uncheckedByUserId: sql<string>`${write.userId}`.as("unchecked_by_user_id"),
              uncheckedAt: sql<Date>`${write.now.toISOString()}::timestamptz`.as("unchecked_at"),
            })
            .from(organization)
            .where(
              and(
                eq(organization.id, write.organizationId),
                workspaceReachableBy(write.userId, organization.id),
              ),
            ),
        )
        .onConflictDoNothing(),
    ),
});

const deleteRow = SqlSchema.void({
  Request: KeySchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .delete(workspaceUncheckedAppRepository)
        .where(
          and(
            eq(workspaceUncheckedAppRepository.organizationId, key.organizationId),
            namedRepository(key.repository),
            workspaceReachableBy(key.userId, workspaceUncheckedAppRepository.organizationId),
          ),
        ),
    ),
});

/** The repositories unchecked in the workspace, newest unchecked first; none where the account is not a member of it. */
export function listWorkspaceUncheckedAppRepositories(
  userId: string,
  organizationId: string,
): TaskStoreEffect<readonly WorkspaceUncheckedAppRepositoryRow[]> {
  return Effect.map(findRows({ userId, organizationId }), (rows) =>
    rows.map((row) => ({
      repository: row.repository,
      uncheckedByUserId: row.uncheckedByUserId,
      uncheckedAt: row.uncheckedAt.getTime(),
    })),
  );
}

/**
 * The names of the repositories unchecked in the workspace, as they were
 * unchecked, for a reach through its installation to leave out; read by
 * the service alone, for any member or none.
 */
export function uncheckedAppRepositoryNames(
  organizationId: string,
): TaskStoreEffect<readonly string[]> {
  return Effect.map(findNames({ organizationId }), (rows) => rows.map((row) => row.repository));
}

/**
 * Checks the repository in the workspace, deleting its row, or unchecks it
 * as the account's at the instant given, where the account is a member of
 * the workspace; anything else moves nothing.
 */
export function setWorkspaceAppRepositoryChecked(
  userId: string,
  organizationId: string,
  repository: string,
  checked: boolean,
  now: Date,
): TaskStoreEffect<void> {
  return checked
    ? deleteRow({ userId, organizationId, repository })
    : insertRow({ userId, organizationId, repository, now });
}
