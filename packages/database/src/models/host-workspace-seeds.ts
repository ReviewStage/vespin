import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  hostWorkspaceSeedFailureTable,
  hostWorkspaceSeedTable,
} from "../schemas/host-workspace-seed.js";

type HostWorkspaceSeedEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const SeedKeySchema = Schema.Struct({
  userId: Schema.String,
  deviceId: Schema.String,
  organizationId: Schema.String,
});

export type HostWorkspaceSeedKey = typeof SeedKeySchema.Type;

const SeedSchema = Schema.Struct({
  generation: Schema.Number,
  base: Schema.String,
  repositories: Schema.Array(Schema.String),
  sizeBytes: Schema.Number,
  publishedAt: Schema.Date,
});

export type HostWorkspaceSeed = typeof SeedSchema.Type;

const SEED_COLUMNS = {
  generation: hostWorkspaceSeedTable.generation,
  base: hostWorkspaceSeedTable.base,
  repositories: hostWorkspaceSeedTable.repositories,
  sizeBytes: hostWorkspaceSeedTable.sizeBytes,
  publishedAt: hostWorkspaceSeedTable.publishedAt,
};

const FailureSchema = Schema.Struct({ repository: Schema.String, failure: Schema.String });

export type HostWorkspaceSeedFailure = typeof FailureSchema.Type;

function ownedSeed(key: HostWorkspaceSeedKey) {
  return and(
    eq(hostWorkspaceSeedTable.organizationId, key.organizationId),
    eq(hostWorkspaceSeedTable.deviceId, key.deviceId),
    eq(hostWorkspaceSeedTable.userId, key.userId),
  );
}

function ownedFailure(key: HostWorkspaceSeedKey) {
  return and(
    eq(hostWorkspaceSeedFailureTable.organizationId, key.organizationId),
    eq(hostWorkspaceSeedFailureTable.deviceId, key.deviceId),
    eq(hostWorkspaceSeedFailureTable.userId, key.userId),
  );
}

const findSeed = SqlSchema.findOneOption({
  Request: SeedKeySchema,
  Result: SeedSchema,
  execute: (key) =>
    Database.use((db) =>
      db.select(SEED_COLUMNS).from(hostWorkspaceSeedTable).where(ownedSeed(key)),
    ),
});

const upsertSeed = SqlSchema.findAll({
  Request: Schema.Struct({ ...SeedKeySchema.fields, ...SeedSchema.fields }),
  Result: Schema.Struct({ base: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(hostWorkspaceSeedTable)
        .values({ ...row, repositories: [...row.repositories] })
        .onConflictDoUpdate({
          target: [hostWorkspaceSeedTable.organizationId, hostWorkspaceSeedTable.deviceId],
          set: {
            generation: sql`excluded.generation`,
            base: sql`excluded.base`,
            repositories: sql`excluded.repositories`,
            sizeBytes: sql`excluded.size_bytes`,
            publishedAt: sql`excluded.published_at`,
          },
          setWhere: sql`${eq(hostWorkspaceSeedTable.userId, row.userId)} and ${lt(hostWorkspaceSeedTable.generation, sql`excluded.generation`)}`,
        })
        .returning({ base: hostWorkspaceSeedTable.base }),
    ),
});

const findFailures = SqlSchema.findAll({
  Request: Schema.Struct({ ...SeedKeySchema.fields, since: Schema.Date }),
  Result: FailureSchema,
  execute: ({ since, ...key }) =>
    Database.use((db) =>
      db
        .select({
          repository: hostWorkspaceSeedFailureTable.repository,
          failure: hostWorkspaceSeedFailureTable.failure,
        })
        .from(hostWorkspaceSeedFailureTable)
        .where(and(ownedFailure(key), gte(hostWorkspaceSeedFailureTable.failedAt, since)))
        .orderBy(asc(hostWorkspaceSeedFailureTable.repository)),
    ),
});

const upsertFailures = SqlSchema.void({
  Request: Schema.Struct({
    ...SeedKeySchema.fields,
    failures: Schema.Array(FailureSchema),
    at: Schema.Date,
  }),
  execute: ({ failures, at, ...key }) =>
    Database.use((db) =>
      db
        .insert(hostWorkspaceSeedFailureTable)
        .values(
          failures.map(({ repository, failure }) => ({
            ...key,
            repository,
            failure,
            failedAt: at,
          })),
        )
        .onConflictDoUpdate({
          target: [
            hostWorkspaceSeedFailureTable.organizationId,
            hostWorkspaceSeedFailureTable.deviceId,
            hostWorkspaceSeedFailureTable.repository,
          ],
          set: { failure: sql`excluded.failure`, failedAt: sql`excluded.failed_at` },
          setWhere: eq(hostWorkspaceSeedFailureTable.userId, key.userId),
        }),
    ),
});

const emptyLostSeed = SqlSchema.void({
  Request: Schema.Struct({ ...SeedKeySchema.fields, base: Schema.String }),
  execute: ({ base, ...key }) =>
    Database.use((db) =>
      db
        .update(hostWorkspaceSeedTable)
        .set({ repositories: [] })
        .where(and(ownedSeed(key), eq(hostWorkspaceSeedTable.base, base))),
    ),
});

const deleteLandedFailures = SqlSchema.void({
  Request: Schema.Struct({ ...SeedKeySchema.fields, repositories: Schema.Array(Schema.String) }),
  execute: ({ repositories, ...key }) =>
    Database.use((db) =>
      db
        .delete(hostWorkspaceSeedFailureTable)
        .where(
          and(
            ownedFailure(key),
            inArray(hostWorkspaceSeedFailureTable.repository, [...repositories]),
          ),
        ),
    ),
});

function seedNames(repositories: readonly string[]): readonly string[] {
  return [...new Set(repositories.map((repository) => repository.toLowerCase()))].toSorted();
}

function inTransaction<A>(effect: HostWorkspaceSeedEffect<A>): HostWorkspaceSeedEffect<A> {
  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(effect));
}

export function hostWorkspaceSeed(
  key: HostWorkspaceSeedKey,
): HostWorkspaceSeedEffect<Option.Option<HostWorkspaceSeed>> {
  return findSeed(key);
}

export interface HostWorkspaceSeedPublished extends HostWorkspaceSeedKey {
  readonly generation: number;
  readonly base: string;
  readonly repositories: readonly string[];
  readonly sizeBytes: number;
  readonly at: Date;
}

export function recordHostWorkspaceSeedPublished({
  at,
  ...published
}: HostWorkspaceSeedPublished): HostWorkspaceSeedEffect<boolean> {
  const repositories = seedNames(published.repositories);

  return inTransaction(
    Effect.gen(function* () {
      const kept = yield* upsertSeed({ ...published, repositories, publishedAt: at });

      if (kept.length === 0) return false;

      if (repositories.length > 0) yield* deleteLandedFailures({ ...published, repositories });

      return true;
    }),
  );
}

export function recordHostWorkspaceSeedLost(
  key: HostWorkspaceSeedKey,
  base: string,
): HostWorkspaceSeedEffect<void> {
  return emptyLostSeed({ ...key, base });
}

export function recordHostWorkspaceSeedFailures(
  key: HostWorkspaceSeedKey,
  failures: readonly HostWorkspaceSeedFailure[],
  at: Date,
): HostWorkspaceSeedEffect<void> {
  const byName = new Map(
    failures.map(({ repository, failure }) => [repository.toLowerCase(), failure]),
  );

  if (byName.size === 0) return Effect.void;

  return upsertFailures({
    ...key,
    failures: [...byName].map(([repository, failure]) => ({ repository, failure })),
    at,
  });
}

export function hostWorkspaceSeedFailures(
  key: HostWorkspaceSeedKey,
  since: Date,
): HostWorkspaceSeedEffect<readonly HostWorkspaceSeedFailure[]> {
  return findFailures({ ...key, since });
}
