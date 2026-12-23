import { and, asc, desc, eq, inArray, not, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, inTransaction } from "../core/query.js";
import { findRows } from "../core/rows.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import type { TaskStoreEffect } from "./task-store.js";
import { mirrorWorkspaceRepositories } from "./workspace-repositories.js";
import { workspaceReachableBy } from "./workspace-store.js";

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

const PlaceSchema = Schema.Struct({ userId: Schema.String, organizationId: Schema.String });

const KeySchema = Schema.Struct({ ...PlaceSchema.fields, repository: Schema.String });

const findRepositoryRows = findRows({
  Request: PlaceSchema,
  execute: (place) =>
    Database.use((db) =>
      db
        .select({
          repository: workspaceTokenRepository.repository,
          addedByUserId: workspaceTokenRepository.addedByUserId,
          addedAt: workspaceTokenRepository.addedAt,
        })
        .from(workspaceTokenRepository)
        .where(
          and(
            eq(workspaceTokenRepository.organizationId, place.organizationId),
            workspaceReachableBy(place.userId, workspaceTokenRepository.organizationId),
            ADDER_STANDS,
          ),
        )
        .orderBy(desc(workspaceTokenRepository.addedAt), asc(workspaceTokenRepository.repository)),
    ),
});

const findAdder = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: Schema.Struct({ addedByUserId: Schema.String }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({ addedByUserId: workspaceTokenRepository.addedByUserId })
        .from(workspaceTokenRepository)
        .where(
          and(
            eq(workspaceTokenRepository.organizationId, key.organizationId),
            namedRepository(key.repository),
            workspaceReachableBy(key.userId, workspaceTokenRepository.organizationId),
            ADDER_STANDS,
          ),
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
            addedByUserId: write.userId,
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
    Database.use((db) =>
      db
        .delete(workspaceTokenRepository)
        .where(
          and(
            eq(workspaceTokenRepository.organizationId, key.organizationId),
            or(
              ...key.rows.map((row) =>
                and(
                  namedRepository(row.repository),
                  eq(workspaceTokenRepository.addedByUserId, row.addedByUserId),
                ),
              ),
            ),
            workspaceReachableBy(key.userId, workspaceTokenRepository.organizationId),
          ),
        ),
    ),
});

export function listWorkspaceTokenRepositories(
  userId: string,
  organizationId: string,
): TaskStoreEffect<readonly WorkspaceTokenRepositoryRow[]> {
  return Effect.map(findRepositoryRows({ userId, organizationId }), (rows) =>
    rows.map((row) => ({
      repository: row.repository,
      addedByUserId: row.addedByUserId,
      addedAt: row.addedAt.getTime(),
    })),
  );
}

export function addWorkspaceTokenRepositories(
  userId: string,
  organizationId: string,
  repositories: readonly string[],
  now: Date,
): TaskStoreEffect<void> {
  if (repositories.length === 0) return Effect.void;

  return inTransaction(
    Effect.gen(function* () {
      yield* deleteLeftRows({ organizationId, repositories });
      yield* insertRows({ userId, organizationId, repositories, now });
      yield* mirrorWorkspaceRepositories(organizationId, repositories);
    }),
  );
}

export function workspaceTokenRepositoryAdder(
  userId: string,
  organizationId: string,
  repository: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findAdder({ userId, organizationId, repository }),
    Option.map((row) => row.addedByUserId),
  );
}

export function removeWorkspaceTokenRepositories(
  userId: string,
  organizationId: string,
  rows: readonly Pick<WorkspaceTokenRepositoryRow, "repository" | "addedByUserId">[],
): TaskStoreEffect<void> {
  if (rows.length === 0) return Effect.void;

  return inTransaction(
    Effect.gen(function* () {
      yield* deleteRows({ userId, organizationId, rows });
      yield* mirrorWorkspaceRepositories(
        organizationId,
        rows.map((row) => row.repository),
      );
    }),
  );
}
