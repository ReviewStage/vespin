import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { organization } from "../schemas/auth.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { workspaceAppRepository } from "../schemas/workspace-app-repository.js";
import { workspaceUncheckedAppRepository } from "../schemas/workspace-unchecked-app-repository.js";
import type { TaskStoreEffect } from "./task-store.js";
import { workspaceReachableBy } from "./workspace-store.js";

export interface GrantedRepository {
  readonly id: number;
  readonly fullName: string;
}

const RepositoryIdsSchema = Schema.Array(Schema.Number);

const findCheckedIds = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String }),
  Result: Schema.Struct({ repositoryId: Schema.Number }),
  execute: ({ organizationId }) =>
    Database.use((db) =>
      db
        .select({ repositoryId: workspaceAppRepository.repositoryId })
        .from(workspaceAppRepository)
        .where(eq(workspaceAppRepository.organizationId, organizationId)),
    ),
});

const WriteSchema = Schema.Struct({
  userId: Schema.String,
  organizationId: Schema.String,
  repositoryIds: RepositoryIdsSchema,
});

const insertChecked = SqlSchema.void({
  Request: Schema.Struct({ ...WriteSchema.fields, now: Schema.Date }),
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(workspaceAppRepository)
        .select((qb) =>
          qb
            .select({
              organizationId: organization.id,
              repositoryId: sql<number>`checked.id::bigint`.as("repository_id"),
              checkedByUserId: sql<string>`${write.userId}`.as("checked_by_user_id"),
              checkedAt: sql<Date>`${write.now.toISOString()}::timestamptz`.as("checked_at"),
            })
            .from(organization)
            .crossJoin(
              sql`jsonb_array_elements_text(${JSON.stringify(write.repositoryIds)}::jsonb) as checked(id)`,
            )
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

const deleteChecked = SqlSchema.void({
  Request: WriteSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .delete(workspaceAppRepository)
        .where(
          and(
            eq(workspaceAppRepository.organizationId, write.organizationId),
            inArray(workspaceAppRepository.repositoryId, [...write.repositoryIds]),
            workspaceReachableBy(write.userId, workspaceAppRepository.organizationId),
          ),
        ),
    ),
});

const InstallationSchema = Schema.Struct({
  organizationId: Schema.String,
  installationId: Schema.Number,
});

const endOptOut = SqlSchema.findOneOption({
  Request: InstallationSchema,
  Result: Schema.Struct({ installationId: Schema.Number }),
  execute: ({ organizationId, installationId }) =>
    Database.use((db) =>
      db
        .update(githubInstallation)
        .set({ optOut: false })
        .where(
          and(
            eq(githubInstallation.installationId, installationId),
            eq(githubInstallation.organizationId, organizationId),
            eq(githubInstallation.optOut, true),
          ),
        )
        .returning({ installationId: githubInstallation.installationId }),
    ),
});

const findUncheckedNames = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ repository: Schema.String }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ repository: workspaceUncheckedAppRepository.repository })
        .from(workspaceUncheckedAppRepository)
        .where(eq(workspaceUncheckedAppRepository.organizationId, organizationId)),
    ),
});

const insertCarriedOver = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    repositoryIds: RepositoryIdsSchema,
    now: Schema.Date,
  }),
  execute: ({ organizationId, repositoryIds, now }) =>
    Database.use((db) =>
      db
        .insert(workspaceAppRepository)
        .values(
          repositoryIds.map((repositoryId) => ({ organizationId, repositoryId, checkedAt: now })),
        )
        .onConflictDoNothing(),
    ),
});

export function checkedAppRepositoryIds(
  organizationId: string,
): TaskStoreEffect<ReadonlySet<number>> {
  return Effect.map(
    findCheckedIds({ organizationId }),
    (rows) => new Set(rows.map((row) => row.repositoryId)),
  );
}

export function setWorkspaceAppRepositoriesChecked(
  userId: string,
  organizationId: string,
  repositoryIds: readonly number[],
  checked: boolean,
  now: Date,
): TaskStoreEffect<void> {
  if (repositoryIds.length === 0) return Effect.void;

  return checked
    ? insertChecked({ userId, organizationId, repositoryIds, now })
    : deleteChecked({ userId, organizationId, repositoryIds });
}

export function carryOverOptOut(
  installation: typeof InstallationSchema.Type,
  granted: readonly GrantedRepository[],
  now: Date,
): TaskStoreEffect<void> {
  const { organizationId } = installation;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const ended = yield* endOptOut(installation);

        if (Option.isNone(ended)) return;

        const unchecked = new Set(
          (yield* findUncheckedNames(organizationId)).map((row) => row.repository.toLowerCase()),
        );

        const repositoryIds = granted.flatMap((one) =>
          unchecked.has(one.fullName.toLowerCase()) ? [] : [one.id],
        );

        if (repositoryIds.length === 0) return;
        yield* insertCarriedOver({ organizationId, repositoryIds, now });
      }),
    ),
  );
}
