import { and, eq, inArray, isNotNull, isNull, or, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import type { ManagedWorkspaceDatabase, MemberDatabase } from "../core/scoped-db.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { githubRepository } from "../schemas/github-repository.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import { workspaceUncheckedAppRepository } from "../schemas/workspace-unchecked-app-repository.js";
import { noteGitHubRepositories, type RepositorySighting } from "./github-repositories.js";
import { workspaceReachableBy } from "./workspace-store.js";

const loweredName = sql<string>`lower(${githubRepository.fullName})`;

export class RepositoryUnregistered extends Data.TaggedError("RepositoryUnregistered")<{
  readonly repository: string;
}> {}

export function blankRow({ organizationId, now }: { organizationId: string; now: Date }) {
  const at = sql<Date>`${now.toISOString()}::timestamptz`;

  return {
    id: sql<string>`gen_random_uuid()`.as("id"),
    organizationId: sql<string>`${organizationId}::text`.as("organization_id"),
    githubRepositoryId: githubRepository.id,
    tokenAddedByUserId: sql<string | null>`null::text`.as("token_added_by_user_id"),
    tokenAddedAt: sql<Date | null>`null::timestamptz`.as("token_added_at"),
    appCheckedByUserId: sql<string | null>`null::text`.as("app_checked_by_user_id"),
    appCheckedAt: sql<Date | null>`null::timestamptz`.as("app_checked_at"),
    appUncheckedAt: sql<Date | null>`null::timestamptz`.as("app_unchecked_at"),
    setupScript: sql<string | null>`null::text`.as("setup_script"),
    setupUpdatedAt: sql<Date | null>`null::timestamptz`.as("setup_updated_at"),
    archiveScript: sql<string | null>`null::text`.as("archive_script"),
    createdAt: at.as("created_at"),
    updatedAt: at.as("updated_at"),
  };
}

export const ROW_KEY = [workspaceRepository.organizationId, workspaceRepository.githubRepositoryId];

const openRow = SqlSchema.findOneOption({
  Request: Schema.Struct({
    organizationId: Schema.String,
    repository: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ organizationId, repository, now }) =>
    Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select(blankRow({ organizationId, now }))
            .from(githubRepository)
            .where(eq(loweredName, repository.toLowerCase())),
        )
        .onConflictDoUpdate({ target: ROW_KEY, set: { updatedAt: sql`excluded.updated_at` } })
        .returning({ id: workspaceRepository.id }),
    ),
});

export const openWorkspaceRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: ManagedWorkspaceDatabase,
  repository: string,
  now: Date,
): Effect.fn.Return<string, StoreFailure | RepositoryUnregistered, DatabaseServices> {
  const row = yield* openRow({ organizationId: db.workspace.id, repository, now });

  if (Option.isNone(row)) return yield* new RepositoryUnregistered({ repository });

  return row.value.id;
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

const checkRows = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.NullOr(Schema.String),
    organizationId: Schema.String,
    repositoryIds: RepositoryIdsSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.Number }),
  execute: ({ userId, organizationId, repositoryIds, now }) =>
    Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              ...blankRow({ organizationId, now }),
              appCheckedByUserId: sql<string | null>`${userId}::text`.as("app_checked_by_user_id"),
              appCheckedAt: sql<Date>`${now.toISOString()}::timestamptz`.as("app_checked_at"),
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
          target: ROW_KEY,
          set: {
            appCheckedByUserId: sql`excluded.app_checked_by_user_id`,
            appCheckedAt: sql`excluded.app_checked_at`,
            appUncheckedAt: null,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: isNull(workspaceRepository.appCheckedAt),
        })
        .returning({ id: workspaceRepository.githubRepositoryId }),
    ),
});

const namesOf = (repositoryIds: readonly number[]) =>
  queryBuilder
    .select({ name: loweredName })
    .from(githubRepository)
    .where(inArray(githubRepository.id, [...repositoryIds]));

const RepositoriesKeySchema = Schema.Struct({
  organizationId: Schema.String,
  repositoryIds: RepositoryIdsSchema,
});

const clearTokens = SqlSchema.void({
  Request: RepositoriesKeySchema,
  execute: ({ organizationId, repositoryIds }) =>
    Database.use((db) =>
      db
        .update(workspaceRepository)
        .set({ tokenAddedByUserId: null, tokenAddedAt: null })
        .where(
          and(
            eq(workspaceRepository.organizationId, organizationId),
            inArray(workspaceRepository.githubRepositoryId, [...repositoryIds]),
            isNotNull(workspaceRepository.tokenAddedAt),
          ),
        ),
    ),
});

const deleteTokenRows = SqlSchema.void({
  Request: RepositoriesKeySchema,
  execute: ({ organizationId, repositoryIds }) =>
    Database.use((db) =>
      db
        .delete(workspaceTokenRepository)
        .where(
          and(
            eq(workspaceTokenRepository.organizationId, organizationId),
            inArray(sql`lower(${workspaceTokenRepository.repository})`, namesOf(repositoryIds)),
          ),
        ),
    ),
});

const dropTakenOverTokens = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  repositoryIds: readonly number[],
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (repositoryIds.length === 0) return;

  yield* clearTokens({ organizationId, repositoryIds });
  yield* deleteTokenRows({ organizationId, repositoryIds });
});

const MemberWriteSchema = Schema.Struct({
  userId: Schema.String,
  organizationId: Schema.String,
  repositoryIds: RepositoryIdsSchema,
  now: Schema.Date,
});

const uncheckRows = SqlSchema.void({
  Request: MemberWriteSchema,
  execute: ({ userId, organizationId, repositoryIds, now }) =>
    Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              ...blankRow({ organizationId, now }),
              appUncheckedAt: sql<Date>`${now.toISOString()}::timestamptz`.as("app_unchecked_at"),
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
        .onConflictDoUpdate({
          target: ROW_KEY,
          set: {
            appCheckedByUserId: null,
            appCheckedAt: null,
            appUncheckedAt: sql`coalesce(${workspaceRepository.appUncheckedAt}, excluded.app_unchecked_at)`,
            updatedAt: sql`excluded.updated_at`,
          },
        }),
    ),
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
  Request: RepositoriesKeySchema,
  Result: Schema.Struct({ id: Schema.Number }),
  execute: ({ organizationId, repositoryIds }) =>
    Database.use((db) =>
      db
        .select({ id: workspaceRepository.githubRepositoryId })
        .from(workspaceRepository)
        .where(
          and(
            eq(workspaceRepository.organizationId, organizationId),
            inArray(workspaceRepository.githubRepositoryId, [...repositoryIds]),
            isNotNull(workspaceRepository.appUncheckedAt),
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
  yield* dropTakenOverTokens(
    organizationId,
    checked.map((row) => row.id),
  );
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
    userId: db.userId,
  };

  yield* noteGitHubRepositories(repositories);

  yield* inTransaction(
    checked
      ? Effect.gen(function* () {
          const rows = yield* checkRows(write);
          yield* dropTakenOverTokens(
            workspaceId,
            rows.map((row) => row.id),
          );
          yield* forgetUnchecked(write);
        })
      : Effect.andThen(uncheckRows(write), rememberUnchecked(write)),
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

const CHOSEN = or(
  isNotNull(workspaceRepository.appCheckedAt),
  isNotNull(workspaceRepository.appUncheckedAt),
);

const clearOwnerChecks = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    owners: Schema.Array(Schema.String),
    unchecked: Schema.Boolean,
  }),
  execute: ({ organizationId, owners, unchecked }) =>
    Database.use((db) =>
      db
        .update(workspaceRepository)
        .set({
          appCheckedByUserId: null,
          appCheckedAt: null,
          ...(unchecked && { appUncheckedAt: null }),
        })
        .from(githubRepository)
        .where(
          and(
            eq(workspaceRepository.organizationId, organizationId),
            eq(githubRepository.id, workspaceRepository.githubRepositoryId),
            CHOSEN,
            inArray(ownerOf(githubRepository.fullName), [...owners]),
          ),
        ),
    ),
});

const copyOwnerChecks = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnerMoveSchema.fields, now: Schema.Date }),
  Result: Schema.Struct({ id: Schema.Number, checked: Schema.Boolean }),
  execute: ({ source, target, owners, now }) =>
    Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              ...blankRow({ organizationId: target, now }),
              appCheckedByUserId: workspaceRepository.appCheckedByUserId,
              appCheckedAt: workspaceRepository.appCheckedAt,
              appUncheckedAt: workspaceRepository.appUncheckedAt,
            })
            .from(workspaceRepository)
            .innerJoin(
              githubRepository,
              eq(githubRepository.id, workspaceRepository.githubRepositoryId),
            )
            .where(
              and(
                eq(workspaceRepository.organizationId, source),
                CHOSEN,
                inArray(ownerOf(githubRepository.fullName), [...owners]),
              ),
            )
            .orderBy(workspaceRepository.githubRepositoryId),
        )
        .onConflictDoUpdate({
          target: ROW_KEY,
          set: {
            appCheckedByUserId: sql`excluded.app_checked_by_user_id`,
            appCheckedAt: sql`excluded.app_checked_at`,
            appUncheckedAt: sql`coalesce(${workspaceRepository.appUncheckedAt}, excluded.app_unchecked_at)`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning({
          id: workspaceRepository.githubRepositoryId,
          checked: sql<boolean>`${workspaceRepository.appCheckedAt} is not null`,
        }),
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
  const now = yield* DateTime.nowAsDate;
  yield* clearOwnerChecks({ organizationId: target, owners, unchecked: false });
  const copied = yield* copyOwnerChecks({ ...move, now });
  yield* dropTakenOverTokens(
    target,
    copied.flatMap((row) => (row.checked ? [row.id] : [])),
  );
  yield* clearOwnerChecks({ organizationId: source, owners, unchecked: true });
  yield* deleteRepeatedUnchecked(move);
  yield* moveUnchecked(move);
});
