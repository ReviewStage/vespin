import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { and, eq, inArray, isNotNull, isNull, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { githubRepository } from "../schemas/github-repository.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import { workspaceRepositorySetup } from "../schemas/workspace-sandbox-script.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import { workspaceUncheckedAppRepository } from "../schemas/workspace-unchecked-app-repository.js";
import { noteGitHubRepositories, type RepositorySighting } from "./github-repositories.js";
import { workspaceReachableBy } from "./workspace-store.js";

const NamedSchema = Schema.Struct({
  organizationId: Schema.String,
  names: Schema.Array(Schema.String),
});

const IdSchema = Schema.Struct({ id: Schema.String });

const loweredName = sql<string>`lower(${githubRepository.fullName})`;

const lockRows = SqlSchema.findAll({
  Request: NamedSchema,
  Result: IdSchema,
  execute: ({ organizationId, names }) =>
    Database.use((db) => {
      const named = db
        .select({ id: githubRepository.id })
        .from(githubRepository)
        .where(inArray(loweredName, [...names]))
        .as("named");

      return db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: sql<string>`${organizationId}::text`.as("organization_id"),
              githubRepositoryId: named.id,
              tokenAddedByUserId: sql<null>`null::text`.as("token_added_by_user_id"),
              tokenAddedAt: sql<null>`null::timestamptz`.as("token_added_at"),
              appCheckedByUserId: sql<null>`null::text`.as("app_checked_by_user_id"),
              appCheckedAt: sql<null>`null::timestamptz`.as("app_checked_at"),
              setupScript: sql<null>`null::text`.as("setup_script"),
              archiveScript: sql<null>`null::text`.as("archive_script"),
              createdAt: sql<Date>`now()`.as("created_at"),
              updatedAt: sql<Date>`now()`.as("updated_at"),
            })
            .from(named)
            .orderBy(named.id),
        )
        .onConflictDoUpdate({
          target: [workspaceRepository.organizationId, workspaceRepository.githubRepositoryId],
          set: { updatedAt: sql`excluded.updated_at` },
        })
        .returning({ id: workspaceRepository.id });
    }),
});

const setupScript = alias(workspaceRepositorySetup, "setup_script");

const archiveScript = alias(workspaceRepositorySetup, "archive_script");

const fillRows = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, ids: Schema.Array(Schema.String) }),
  execute: ({ organizationId, ids }) =>
    Database.use((db) =>
      db
        .update(workspaceRepository)
        .set({
          tokenAddedByUserId: sql`${workspaceTokenRepository.addedByUserId}`,
          tokenAddedAt: sql`${workspaceTokenRepository.addedAt}`,
          setupScript: sql`${setupScript.script}`,
          archiveScript: sql`${archiveScript.script}`,
        })
        .from(githubRepository)
        .leftJoin(
          workspaceTokenRepository,
          and(
            eq(workspaceTokenRepository.organizationId, organizationId),
            sql`lower(${workspaceTokenRepository.repository}) = ${loweredName}`,
          ),
        )
        .leftJoin(
          setupScript,
          and(
            eq(setupScript.organizationId, organizationId),
            sql`lower(${setupScript.repository}) = ${loweredName}`,
            eq(setupScript.kind, REPOSITORY_SCRIPT_KIND.SETUP),
          ),
        )
        .leftJoin(
          archiveScript,
          and(
            eq(archiveScript.organizationId, organizationId),
            sql`lower(${archiveScript.repository}) = ${loweredName}`,
            eq(archiveScript.kind, REPOSITORY_SCRIPT_KIND.ARCHIVE),
          ),
        )
        .where(
          and(
            inArray(workspaceRepository.id, [...ids]),
            eq(githubRepository.id, workspaceRepository.githubRepositoryId),
          ),
        ),
    ),
});

export const mirrorWorkspaceRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  repositories: readonly string[],
): Effect.fn.Return<readonly string[], StoreFailure, DatabaseServices> {
  const names = [...new Set(repositories.map((repository) => repository.toLowerCase()))];

  if (names.length === 0) return [];
  const ids = (yield* lockRows({ organizationId, names })).map((row) => row.id);

  if (ids.length > 0) yield* fillRows({ organizationId, ids });

  return ids;
});

const RepositoryIdsSchema = Schema.Array(Schema.Number);

const findCheckedIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.Number }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ id: workspaceRepository.githubRepositoryId })
        .from(workspaceRepository)
        .where(
          and(
            eq(workspaceRepository.organizationId, organizationId),
            isNotNull(workspaceRepository.appCheckedAt),
          ),
        ),
    ),
});

const CheckedRowSchema = Schema.Struct({ id: Schema.Number });

const checkRows = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.NullOr(Schema.String),
    organizationId: Schema.String,
    repositoryIds: RepositoryIdsSchema,
    now: Schema.Date,
  }),
  Result: CheckedRowSchema,
  execute: ({ userId, organizationId, repositoryIds, now }) => {
    const checkedAt = sql<Date>`${now.toISOString()}::timestamptz`;

    return Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: sql<string>`${organizationId}::text`.as("organization_id"),
              githubRepositoryId: githubRepository.id,
              tokenAddedByUserId: sql<null>`null::text`.as("token_added_by_user_id"),
              tokenAddedAt: sql<null>`null::timestamptz`.as("token_added_at"),
              appCheckedByUserId: sql<string | null>`${userId}::text`.as("app_checked_by_user_id"),
              appCheckedAt: checkedAt.as("app_checked_at"),
              setupScript: sql<null>`null::text`.as("setup_script"),
              archiveScript: sql<null>`null::text`.as("archive_script"),
              createdAt: checkedAt.as("created_at"),
              updatedAt: checkedAt.as("updated_at"),
            })
            .from(githubRepository)
            .where(
              and(
                inArray(githubRepository.id, [...repositoryIds]),
                userId === null ? undefined : workspaceReachableBy(userId, sql`${organizationId}`),
              ),
            )
            .orderBy(githubRepository.id),
        )
        .onConflictDoUpdate({
          target: [workspaceRepository.organizationId, workspaceRepository.githubRepositoryId],
          set: {
            appCheckedByUserId: sql`excluded.app_checked_by_user_id`,
            appCheckedAt: sql`excluded.app_checked_at`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: isNull(workspaceRepository.appCheckedAt),
        })
        .returning({ id: workspaceRepository.githubRepositoryId }),
    );
  },
});

const namesOf = (repositoryIds: readonly number[]) =>
  queryBuilder
    .select({ name: loweredName })
    .from(githubRepository)
    .where(inArray(githubRepository.id, [...repositoryIds]));

const deleteTokenRows = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, repositoryIds: RepositoryIdsSchema }),
  Result: Schema.Struct({ repository: Schema.String }),
  execute: ({ organizationId, repositoryIds }) =>
    Database.use((db) =>
      db
        .delete(workspaceTokenRepository)
        .where(
          and(
            eq(workspaceTokenRepository.organizationId, organizationId),
            inArray(sql`lower(${workspaceTokenRepository.repository})`, namesOf(repositoryIds)),
          ),
        )
        .returning({ repository: workspaceTokenRepository.repository }),
    ),
});

const dropTakenOverTokens = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  checked: readonly (typeof CheckedRowSchema.Type)[],
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (checked.length === 0) return;

  const dropped = yield* deleteTokenRows({
    organizationId,
    repositoryIds: checked.map((row) => row.id),
  });

  yield* mirrorWorkspaceRepositories(
    organizationId,
    dropped.map((row) => row.repository),
  );
});

const uncheckRows = SqlSchema.void({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    organizationId: Schema.String,
    repositoryIds: RepositoryIdsSchema,
    now: Schema.Date,
  }),
  execute: ({ db, organizationId, repositoryIds, now }) =>
    db.updateWorkspaceRepositories(
      {
        appCheckedByUserId: null,
        appCheckedAt: null,
        updatedAt: sql`${now.toISOString()}::timestamptz`,
      },
      and(
        eq(workspaceRepository.organizationId, organizationId),
        inArray(workspaceRepository.githubRepositoryId, [...repositoryIds]),
      ),
    ),
});

const MemberWriteSchema = Schema.Struct({
  userId: Schema.String,
  organizationId: Schema.String,
  repositoryIds: RepositoryIdsSchema,
  now: Schema.Date,
});

const rememberUnchecked = SqlSchema.void({
  Request: MemberWriteSchema,
  execute: ({ userId, organizationId, repositoryIds, now }) =>
    Database.use((db) =>
      db
        .insert(workspaceUncheckedAppRepository)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: sql<string>`${organizationId}::text`.as("organization_id"),
              repository: githubRepository.fullName,
              uncheckedByUserId: sql<string>`${userId}::text`.as("unchecked_by_user_id"),
              uncheckedAt: sql<Date>`${now.toISOString()}::timestamptz`.as("unchecked_at"),
            })
            .from(githubRepository)
            .where(
              and(
                inArray(githubRepository.id, [...repositoryIds]),
                workspaceReachableBy(userId, sql`${organizationId}`),
              ),
            )
            .orderBy(githubRepository.id),
        )
        .onConflictDoNothing(),
    ),
});

const forgetUnchecked = SqlSchema.void({
  Request: MemberWriteSchema,
  execute: ({ userId, organizationId, repositoryIds }) =>
    Database.use((db) =>
      db
        .delete(workspaceUncheckedAppRepository)
        .where(
          and(
            eq(workspaceUncheckedAppRepository.organizationId, organizationId),
            inArray(
              sql`lower(${workspaceUncheckedAppRepository.repository})`,
              namesOf(repositoryIds),
            ),
            workspaceReachableBy(userId, workspaceUncheckedAppRepository.organizationId),
          ),
        ),
    ),
});

const claimCarryOver = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    installationId: Schema.Number,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ installationId: Schema.Number }),
  execute: ({ organizationId, installationId, now }) =>
    Database.use((db) =>
      db
        .update(githubInstallation)
        .set({ appChecksCarriedAt: sql`${now.toISOString()}::timestamptz` })
        .where(
          and(
            eq(githubInstallation.installationId, installationId),
            eq(githubInstallation.organizationId, organizationId),
            isNull(githubInstallation.appChecksCarriedAt),
          ),
        )
        .returning({ installationId: githubInstallation.installationId }),
    ),
});

const findUncheckedIds = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, repositoryIds: RepositoryIdsSchema }),
  Result: Schema.Struct({ id: Schema.Number }),
  execute: ({ organizationId, repositoryIds }) =>
    Database.use((db) =>
      db
        .select({ id: githubRepository.id })
        .from(githubRepository)
        .innerJoin(
          workspaceUncheckedAppRepository,
          sql`lower(${workspaceUncheckedAppRepository.repository}) = ${loweredName}`,
        )
        .where(
          and(
            eq(workspaceUncheckedAppRepository.organizationId, organizationId),
            inArray(githubRepository.id, [...repositoryIds]),
          ),
        ),
    ),
});

const checkUnlessUnchecked = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  granted: readonly RepositorySighting[],
  now: Date,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (granted.length === 0) return;
  const grantedIds = granted.map((one) => one.id);

  const unchecked = new Set(
    (yield* findUncheckedIds({ organizationId, repositoryIds: grantedIds })).map((row) => row.id),
  );

  const repositoryIds = grantedIds.filter((id) => !unchecked.has(id));

  if (repositoryIds.length === 0) return;
  const checked = yield* checkRows({ userId: null, organizationId, repositoryIds, now });
  yield* dropTakenOverTokens(organizationId, checked);
});

export function checkedAppRepositoryIds(
  organizationId: string,
): Effect.Effect<ReadonlySet<number>, StoreFailure, DatabaseServices> {
  return Effect.map(findCheckedIds(organizationId), (rows) => new Set(rows.map((row) => row.id)));
}

export const setAppRepositoriesChecked = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  repositories: readonly RepositorySighting[],
  checked: boolean,
  now: Date,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (repositories.length === 0) return;

  const write = {
    organizationId: workspaceId,
    repositoryIds: repositories.map((one) => one.id),
    now,
  };

  yield* noteGitHubRepositories(repositories);

  yield* inTransaction(
    checked
      ? Effect.andThen(
          forgetUnchecked({ ...write, userId: db.userId }),
          Effect.flatMap(checkRows({ ...write, userId: db.userId }), (rows) =>
            dropTakenOverTokens(workspaceId, rows),
          ),
        )
      : Effect.andThen(
          uncheckRows({ ...write, db }),
          rememberUnchecked({ ...write, userId: db.userId }),
        ),
  );
});

const findWorkspaceOfInstallation = SqlSchema.findOneOption({
  Request: Schema.Number,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (installationId) =>
    Database.use((db) =>
      db
        .select({ organizationId: githubInstallation.organizationId })
        .from(githubInstallation)
        .where(eq(githubInstallation.installationId, installationId)),
    ),
});

export const checkGrantedAppRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  installationId: number,
  granted: readonly RepositorySighting[],
  now: Date,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (granted.length === 0) return;
  const workspace = yield* findWorkspaceOfInstallation(installationId);

  if (Option.isNone(workspace)) return;

  yield* noteGitHubRepositories(granted);
  yield* inTransaction(checkUnlessUnchecked(workspace.value.organizationId, granted, now));
});

export const carryOverUnchecked = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  installationId: number,
  granted: readonly RepositorySighting[],
  now: Date,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  yield* noteGitHubRepositories(granted);

  yield* inTransaction(
    Effect.gen(function* () {
      const claimed = yield* claimCarryOver({ organizationId, installationId, now });

      if (claimed.length === 0) return;

      yield* checkUnlessUnchecked(organizationId, granted, now);
    }),
  );
});

const targetUnchecked = alias(workspaceUncheckedAppRepository, "target_unchecked");

const OwnerMoveSchema = Schema.Struct({
  source: Schema.String,
  target: Schema.String,
  owners: Schema.Array(Schema.String),
});

const ownerOf = (fullName: SQLWrapper) => sql<string>`lower(split_part(${fullName}, '/', 1))`;

const clearOwnerChecks = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, owners: Schema.Array(Schema.String) }),
  execute: ({ organizationId, owners }) =>
    Database.use((db) =>
      db
        .update(workspaceRepository)
        .set({ appCheckedByUserId: null, appCheckedAt: null })
        .from(githubRepository)
        .where(
          and(
            eq(workspaceRepository.organizationId, organizationId),
            eq(githubRepository.id, workspaceRepository.githubRepositoryId),
            isNotNull(workspaceRepository.appCheckedAt),
            inArray(ownerOf(githubRepository.fullName), [...owners]),
          ),
        ),
    ),
});

const copyOwnerChecks = SqlSchema.findAll({
  Request: OwnerMoveSchema,
  Result: CheckedRowSchema,
  execute: ({ source, target, owners }) =>
    Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: sql<string>`${target}::text`.as("organization_id"),
              githubRepositoryId: workspaceRepository.githubRepositoryId,
              tokenAddedByUserId: sql<null>`null::text`.as("token_added_by_user_id"),
              tokenAddedAt: sql<null>`null::timestamptz`.as("token_added_at"),
              appCheckedByUserId: workspaceRepository.appCheckedByUserId,
              appCheckedAt: workspaceRepository.appCheckedAt,
              setupScript: sql<null>`null::text`.as("setup_script"),
              archiveScript: sql<null>`null::text`.as("archive_script"),
              createdAt: sql<Date>`now()`.as("created_at"),
              updatedAt: sql<Date>`now()`.as("updated_at"),
            })
            .from(workspaceRepository)
            .innerJoin(
              githubRepository,
              eq(githubRepository.id, workspaceRepository.githubRepositoryId),
            )
            .where(
              and(
                eq(workspaceRepository.organizationId, source),
                isNotNull(workspaceRepository.appCheckedAt),
                inArray(ownerOf(githubRepository.fullName), [...owners]),
              ),
            )
            .orderBy(workspaceRepository.githubRepositoryId),
        )
        .onConflictDoUpdate({
          target: [workspaceRepository.organizationId, workspaceRepository.githubRepositoryId],
          set: {
            appCheckedByUserId: sql`excluded.app_checked_by_user_id`,
            appCheckedAt: sql`excluded.app_checked_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning({ id: workspaceRepository.githubRepositoryId }),
    ),
});

const deleteRepeatedUnchecked = SqlSchema.void({
  Request: OwnerMoveSchema,
  execute: ({ source, target, owners }) =>
    Database.use((db) =>
      db.delete(workspaceUncheckedAppRepository).where(
        and(
          eq(workspaceUncheckedAppRepository.organizationId, source),
          inArray(ownerOf(workspaceUncheckedAppRepository.repository), [...owners]),
          sql`exists ${queryBuilder
            .select({ one: targetUnchecked.id })
            .from(targetUnchecked)
            .where(
              and(
                eq(targetUnchecked.organizationId, target),
                sql`lower(${targetUnchecked.repository}) = lower(${workspaceUncheckedAppRepository.repository})`,
              ),
            )}`,
        ),
      ),
    ),
});

const moveUnchecked = SqlSchema.void({
  Request: OwnerMoveSchema,
  execute: ({ source, target, owners }) =>
    Database.use((db) =>
      db
        .update(workspaceUncheckedAppRepository)
        .set({ organizationId: target })
        .where(
          and(
            eq(workspaceUncheckedAppRepository.organizationId, source),
            inArray(ownerOf(workspaceUncheckedAppRepository.repository), [...owners]),
          ),
        ),
    ),
});

export const moveAppRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  source: string,
  target: string,
  logins: readonly string[],
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  const owners = [...new Set(logins.map((login) => login.toLowerCase()))];

  if (owners.length === 0) return;
  const move = { source, target, owners };
  yield* deleteRepeatedUnchecked(move);
  yield* moveUnchecked(move);
  yield* clearOwnerChecks({ organizationId: target, owners });
  yield* dropTakenOverTokens(target, yield* copyOwnerChecks(move));
  yield* clearOwnerChecks({ organizationId: source, owners });
});
