import { and, asc, desc, eq, inArray, not, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, inTransaction } from "../core/query.js";
import { findRows } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import type { TaskStoreEffect } from "./task-store.js";
import { mirrorWorkspaceRepositories } from "./workspace-repositories.js";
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
  workspaceTokenRepository.addedByUserId,
  workspaceTokenRepository.organizationId,
);

const PlaceSchema = Schema.Struct({ db: MemberDatabaseSchema, organizationId: Schema.String });

const KeySchema = Schema.Struct({ ...PlaceSchema.fields, repository: Schema.String });

const findRepositoryRows = findRows({
  Request: PlaceSchema,
  decode: { addedByUserId: Schema.String },
  execute: (place) =>
    place.db
      .selectTokenRepositories(
        {
          repository: workspaceTokenRepository.repository,
          addedByUserId: workspaceTokenRepository.addedByUserId,
          addedAt: workspaceTokenRepository.addedAt,
        },
        and(eq(workspaceTokenRepository.organizationId, place.organizationId), ADDER_STANDS),
      )
      .orderBy(desc(workspaceTokenRepository.addedAt), asc(workspaceTokenRepository.repository)),
});

const findAdder = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: Schema.Struct({ addedByUserId: Schema.String }),
  execute: (key) =>
    key.db.selectTokenRepositories(
      { addedByUserId: workspaceTokenRepository.addedByUserId },
      and(
        eq(workspaceTokenRepository.organizationId, key.organizationId),
        namedRepository(key.repository),
        ADDER_STANDS,
      ),
    ),
});

const RepositoriesSchema = Schema.Array(Schema.String);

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
            not(ADDER_STANDS),
          ),
        ),
    ),
});

const insertRows = SqlSchema.void({
  Request: Schema.Struct({
    ...PlaceSchema.fields,
    repositories: RepositoriesSchema,
    now: Schema.Date,
  }),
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

const deleteRows = SqlSchema.void({
  Request: Schema.Struct({
    ...PlaceSchema.fields,
    rows: Schema.Array(Schema.Struct({ repository: Schema.String, addedByUserId: Schema.String })),
  }),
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
      yield* deleteLeftRows({ organizationId: workspaceId, repositories });
      yield* insertRows({ db, organizationId: workspaceId, repositories, now });
      yield* mirrorWorkspaceRepositories(workspaceId, repositories);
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
      yield* deleteRows({ db, organizationId: workspaceId, rows });
      yield* mirrorWorkspaceRepositories(
        workspaceId,
        rows.map((row) => row.repository),
      );
    }),
  );
}
