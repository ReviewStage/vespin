import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, inTransaction } from "../core/query.js";
import { findRows } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { githubRepository } from "../schemas/github-repository.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import { repositoryIdNamed, repositoryNameOf } from "./repository-ids.js";
import type { TaskStoreEffect } from "./task-store.js";
import { blankRow, ROW_KEY } from "./workspace-repositories.js";
import { reachesWorkspace, workspaceReachableBy } from "./workspace-store.js";

export interface WorkspaceTokenRepositoryRow {
  readonly repository: string;
  readonly addedByUserId: string;
  readonly addedAt: number;
}

function namedAnyRepository(repositories: readonly string[]): SQL {
  return inArray(
    sql`lower(${workspaceTokenRepository.repository})`,
    repositories.map((repository) => repository.toLowerCase()),
  );
}

function namedRepository(repository: string): SQL {
  return sql`lower(${workspaceTokenRepository.repository}) = lower(${repository})`;
}

const ADDER_STANDS = workspaceReachableBy(
  workspaceRepository.tokenAddedByUserId,
  workspaceRepository.organizationId,
);

const COPIED_ADDER_STANDS = workspaceReachableBy(
  workspaceTokenRepository.addedByUserId,
  workspaceTokenRepository.organizationId,
);

const REPOSITORY = repositoryNameOf(workspaceRepository.githubRepositoryId);

const PlaceSchema = Schema.Struct({ db: MemberDatabaseSchema, organizationId: Schema.String });

const KeySchema = Schema.Struct({ ...PlaceSchema.fields, repository: Schema.String });

const findRepositoryRows = findRows({
  Request: PlaceSchema,
  decode: { addedByUserId: Schema.String, addedAt: Schema.Date },
  execute: (place) =>
    place.db
      .selectWorkspaceRepositories(
        {
          repository: REPOSITORY,
          addedByUserId: workspaceRepository.tokenAddedByUserId,
          addedAt: workspaceRepository.tokenAddedAt,
        },
        and(
          eq(workspaceRepository.organizationId, place.organizationId),
          isNotNull(workspaceRepository.tokenAddedAt),
          ADDER_STANDS,
        ),
      )
      .orderBy(desc(workspaceRepository.tokenAddedAt), asc(REPOSITORY)),
});

const findAdder = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: Schema.Struct({ addedByUserId: Schema.String }),
  execute: (key) =>
    key.db.selectWorkspaceRepositories(
      { addedByUserId: workspaceRepository.tokenAddedByUserId },
      and(
        eq(workspaceRepository.organizationId, key.organizationId),
        eq(workspaceRepository.githubRepositoryId, repositoryIdNamed(key.repository)),
        ADDER_STANDS,
      ),
    ),
});

const RepositoriesSchema = Schema.Array(Schema.String);

const RepositoriesWriteSchema = Schema.Struct({
  ...PlaceSchema.fields,
  repositories: RepositoriesSchema,
  now: Schema.Date,
});

const upsertTokens = SqlSchema.void({
  Request: RepositoriesWriteSchema,
  execute: ({ db: member, organizationId, repositories, now }) =>
    Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              ...blankRow({ organizationId, now }),
              tokenAddedByUserId: sql<string>`${member.userId}::text`.as("token_added_by_user_id"),
              tokenAddedAt: sql<Date>`${now.toISOString()}::timestamptz`.as("token_added_at"),
            })
            .from(githubRepository)
            .where(
              inArray(
                sql`lower(${githubRepository.fullName})`,
                repositories.map((repository) => repository.toLowerCase()),
              ),
            )
            .orderBy(githubRepository.id),
        )
        .onConflictDoUpdate({
          target: ROW_KEY,
          set: {
            tokenAddedByUserId: sql`excluded.token_added_by_user_id`,
            tokenAddedAt: sql`excluded.token_added_at`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: sql`(${isNull(workspaceRepository.tokenAddedAt)} or ${not(ADDER_STANDS)})`,
        }),
    ),
});

const deleteLeftRows = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, repositories: RepositoriesSchema }),
  execute: (key) =>
    Database.use((db) =>
      db
        .delete(workspaceTokenRepository)
        .where(
          and(
            eq(workspaceTokenRepository.organizationId, key.organizationId),
            namedAnyRepository(key.repositories),
            not(COPIED_ADDER_STANDS),
          ),
        ),
    ),
});

const insertRows = SqlSchema.void({
  Request: RepositoriesWriteSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(workspaceTokenRepository)
        .values(
          write.repositories.map((repository) => ({
            organizationId: write.organizationId,
            repository,
            addedByUserId: write.db.userId,
            addedAt: write.now,
          })),
        )
        .onConflictDoNothing(),
    ),
});

const RowsKeySchema = Schema.Struct({
  ...PlaceSchema.fields,
  rows: Schema.Array(Schema.Struct({ repository: Schema.String, addedByUserId: Schema.String })),
});

const clearTokens = SqlSchema.void({
  Request: RowsKeySchema,
  execute: ({ db, organizationId, rows }) =>
    db.updateWorkspaceRepositories(
      { tokenAddedByUserId: null, tokenAddedAt: null },
      and(
        eq(workspaceRepository.organizationId, organizationId),
        or(
          ...rows.map((row) =>
            and(
              eq(workspaceRepository.githubRepositoryId, repositoryIdNamed(row.repository)),
              eq(workspaceRepository.tokenAddedByUserId, row.addedByUserId),
            ),
          ),
        ),
      ),
    ),
});

const deleteRows = SqlSchema.void({
  Request: RowsKeySchema,
  execute: (key) =>
    key.db.deleteTokenRepositories(
      sql`${and(
        eq(workspaceTokenRepository.organizationId, key.organizationId),
        or(
          ...key.rows.map((row) =>
            and(
              namedRepository(row.repository),
              eq(workspaceTokenRepository.addedByUserId, row.addedByUserId),
            ),
          ),
        ),
      )}`,
    ),
});

export function listWorkspaceTokenRepositories(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<readonly WorkspaceTokenRepositoryRow[]> {
  return Effect.map(findRepositoryRows({ db, organizationId: workspaceId }), (rows) =>
    rows.map((row) => ({
      repository: row.repository,
      addedByUserId: row.addedByUserId,
      addedAt: row.addedAt.getTime(),
    })),
  );
}

export function addWorkspaceTokenRepositories(
  db: MemberDatabase,
  workspaceId: string,
  repositories: readonly string[],
  now: Date,
): TaskStoreEffect<void> {
  if (repositories.length === 0) return Effect.void;

  return inTransaction(
    Effect.gen(function* () {
      if (!(yield* reachesWorkspace(db, workspaceId))) return;
      yield* upsertTokens({ db, organizationId: workspaceId, repositories, now });
      yield* deleteLeftRows({ organizationId: workspaceId, repositories });
      yield* insertRows({ db, organizationId: workspaceId, repositories, now });
    }),
  );
}

export function workspaceTokenRepositoryAdder(
  db: MemberDatabase,
  workspaceId: string,
  repository: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findAdder({ db, organizationId: workspaceId, repository }),
    Option.map((row) => row.addedByUserId),
  );
}

export function removeWorkspaceTokenRepositories(
  db: MemberDatabase,
  workspaceId: string,
  rows: readonly Pick<WorkspaceTokenRepositoryRow, "repository" | "addedByUserId">[],
): TaskStoreEffect<void> {
  if (rows.length === 0) return Effect.void;

  return inTransaction(
    Effect.gen(function* () {
      yield* clearTokens({ db, organizationId: workspaceId, rows });
      yield* deleteRows({ db, organizationId: workspaceId, rows });
    }),
  );
}
