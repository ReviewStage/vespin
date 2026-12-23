import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { findRows } from "../core/rows.js";
import { organization } from "../schemas/auth.js";
import { workspaceUncheckedAppRepository } from "../schemas/workspace-unchecked-app-repository.js";
import type { TaskStoreEffect } from "./task-store.js";
import { workspaceReachableBy } from "./workspace-store.js";

export interface WorkspaceUncheckedAppRepositoryRow {
  readonly repository: string;
  readonly uncheckedByUserId: string | null;
  readonly uncheckedAt: number;
}

function namedRepository(repository: string): SQL {
  return sql`lower(${workspaceUncheckedAppRepository.repository}) = lower(${repository})`;
}

const PlaceSchema = Schema.Struct({ userId: Schema.String, organizationId: Schema.String });

const KeySchema = Schema.Struct({ ...PlaceSchema.fields, repository: Schema.String });

const findRepositoryRows = findRows({
  Request: PlaceSchema,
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

export function listWorkspaceUncheckedAppRepositories(
  userId: string,
  organizationId: string,
): TaskStoreEffect<readonly WorkspaceUncheckedAppRepositoryRow[]> {
  return Effect.map(findRepositoryRows({ userId, organizationId }), (rows) =>
    rows.map((row) => ({
      repository: row.repository,
      uncheckedByUserId: row.uncheckedByUserId,
      uncheckedAt: row.uncheckedAt.getTime(),
    })),
  );
}

export function uncheckedAppRepositoryNames(
  organizationId: string,
): TaskStoreEffect<readonly string[]> {
  return Effect.map(findNames({ organizationId }), (rows) => rows.map((row) => row.repository));
}

const copyRows = SqlSchema.void({
  Request: Schema.Struct({
    sourceOrganizationId: Schema.String,
    targetOrganizationId: Schema.String,
    ownerLogins: Schema.Array(Schema.String),
  }),
  execute: ({ sourceOrganizationId, targetOrganizationId, ownerLogins }) =>
    Database.use((db) =>
      db
        .insert(workspaceUncheckedAppRepository)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: sql<string>`${targetOrganizationId}`.as("organization_id"),
              repository: workspaceUncheckedAppRepository.repository,
              uncheckedByUserId: workspaceUncheckedAppRepository.uncheckedByUserId,
              uncheckedAt: workspaceUncheckedAppRepository.uncheckedAt,
            })
            .from(workspaceUncheckedAppRepository)
            .where(
              and(
                eq(workspaceUncheckedAppRepository.organizationId, sourceOrganizationId),
                inArray(
                  sql`lower(split_part(${workspaceUncheckedAppRepository.repository}, '/', 1))`,
                  [...ownerLogins],
                ),
              ),
            ),
        )
        .onConflictDoNothing(),
    ),
});

const deleteOwnerRows = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    ownerLogins: Schema.Array(Schema.String),
  }),
  execute: ({ organizationId, ownerLogins }) =>
    Database.use((db) =>
      db
        .delete(workspaceUncheckedAppRepository)
        .where(
          and(
            eq(workspaceUncheckedAppRepository.organizationId, organizationId),
            inArray(sql`lower(split_part(${workspaceUncheckedAppRepository.repository}, '/', 1))`, [
              ...ownerLogins,
            ]),
          ),
        ),
    ),
});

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

export function migrateWorkspaceUncheckedAppRepositories(
  sourceOrganizationId: string,
  targetOrganizationId: string,
  ownerLogins: readonly string[],
): TaskStoreEffect<void> {
  const normalized = [...new Set(ownerLogins.map((login) => login.toLowerCase()))];

  if (normalized.length === 0) return Effect.void;

  return Effect.andThen(
    copyRows({ sourceOrganizationId, targetOrganizationId, ownerLogins: normalized }),
    deleteOwnerRows({ organizationId: sourceOrganizationId, ownerLogins: normalized }),
  );
}
