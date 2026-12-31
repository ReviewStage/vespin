import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { SANDBOX_SEED } from "@repo/features/sandbox-request-wire";
import { and, asc, eq, gte, inArray, isNull, lt, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import { device } from "../schemas/device.js";
import {
  hostWorkspaceSeedFailureTable,
  hostWorkspaceSeedTable,
} from "../schemas/host-workspace-seed.js";
import { repositoryIdNamed, repositoryIdsNamed, resolvedRepositoryId } from "./repository-ids.js";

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
  imageDigest: Schema.NullOr(Schema.String),
  publishedAt: Schema.Date,
});

export type HostWorkspaceSeed = typeof SeedSchema.Type;

const SEED_COLUMNS = {
  generation: hostWorkspaceSeedTable.generation,
  base: hostWorkspaceSeedTable.base,
  repositories: hostWorkspaceSeedTable.repositories,
  sizeBytes: hostWorkspaceSeedTable.sizeBytes,
  imageDigest: hostWorkspaceSeedTable.imageDigest,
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
        .values({
          ...row,
          repositories: [...row.repositories],
          repositoryIds: repositoryIdsNamed(row.repositories),
        })
        .onConflictDoUpdate({
          target: [hostWorkspaceSeedTable.organizationId, hostWorkspaceSeedTable.deviceId],
          set: {
            generation: sql`excluded.generation`,
            base: sql`excluded.base`,
            repositories: sql`excluded.repositories`,
            repositoryIds: sql`excluded.repository_ids`,
            sizeBytes: sql`excluded.size_bytes`,
            imageDigest: sql`excluded.image_digest`,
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
            repositoryId: repositoryIdNamed(repository),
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
          set: {
            repositoryId: resolvedRepositoryId(hostWorkspaceSeedFailureTable.repositoryId),
            failure: sql`excluded.failure`,
            failedAt: sql`excluded.failed_at`,
          },
          setWhere: eq(hostWorkspaceSeedFailureTable.userId, key.userId),
        }),
    ),
});

export const invalidateMovedMacSeeds = SqlSchema.void({
  Request: Schema.Struct({ organizationId: Schema.String, logins: Schema.Array(Schema.String) }),
  execute: ({ organizationId, logins }) => {
    const seeds = hostWorkspaceSeedTable;

    const moved = inArray(
      sql`split_part(repository, '/', 1)`,
      logins.map((login) => login.toLowerCase()),
    );

    const containsMoved = sql`exists (select 1 from unnest(${seeds.repositories}) as repository where ${moved})`;

    return Database.use((db) =>
      db
        .update(seeds)
        .set({
          generation: sql`${seeds.generation} + 1`,
          base: sql`case when ${containsMoved} then ${SANDBOX_SEED.EMPTY_BASE} else ${seeds.base} end`,
          repositories: sql`case when ${containsMoved} then '{}'::text[] else ${seeds.repositories} end`,
          repositoryIds: sql`case when ${containsMoved} then '{}'::bigint[] else ${seeds.repositoryIds} end`,
          imageDigest: sql`case when ${containsMoved} then null else ${seeds.imageDigest} end`,
          sizeBytes: sql`case when ${containsMoved} then 0 else ${seeds.sizeBytes} end`,
        })
        .where(eq(seeds.organizationId, organizationId)),
    );
  },
});

const emptyLostSeed = SqlSchema.void({
  Request: Schema.Struct({ ...SeedKeySchema.fields, base: Schema.String }),
  execute: ({ base, ...key }) =>
    Database.use((db) =>
      db
        .update(hostWorkspaceSeedTable)
        .set({ repositories: [], repositoryIds: [], imageDigest: null })
        .where(and(ownedSeed(key), eq(hostWorkspaceSeedTable.base, base))),
    ),
});

const updateSeedImage = SqlSchema.void({
  Request: Schema.Struct({
    ...SeedKeySchema.fields,
    base: Schema.String,
    imageDigest: Schema.String,
  }),
  execute: ({ base, imageDigest, ...key }) =>
    Database.use((db) =>
      db
        .update(hostWorkspaceSeedTable)
        .set({ imageDigest })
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

const lastUsedMembership = alias(member, "last_used_membership");

const lastUsedMembershipOfOwner = sql`(
  select ${lastUsedMembership.id} from ${member} as "last_used_membership"
  where ${lastUsedMembership.userId} = ${device.userId}
  order by (
    select max(${agentTable.createdAt}) from ${agentTable}
    where ${agentTable.userId} = ${lastUsedMembership.userId}
      and ${agentTable.organizationId} = ${lastUsedMembership.organizationId}
  ) desc nulls last, ${lastUsedMembership.createdAt} desc
  limit 1
)`;

const seedingMacs = and(
  isNull(device.removedAt),
  isNull(device.setup),
  sql`${DEVICE_CAPABILITY.VM_SEEDS} = any(${device.capabilities})`,
);

const seedKeysWhere = (where: SQL | undefined) =>
  Database.use((db) =>
    db
      .select({
        userId: device.userId,
        deviceId: device.id,
        organizationId: member.organizationId,
      })
      .from(device)
      .innerJoin(
        member,
        and(eq(member.userId, device.userId), eq(member.id, lastUsedMembershipOfOwner)),
      )
      .where(and(seedingMacs, where)),
  );

const MacSchema = Schema.Struct({ userId: Schema.String, deviceId: Schema.String });

const findSeedKeyOfMac = SqlSchema.findOneOption({
  Request: MacSchema,
  Result: SeedKeySchema,
  execute: ({ userId, deviceId }) =>
    seedKeysWhere(and(eq(device.userId, userId), eq(device.id, deviceId))),
});

const findSeedKeysOfWorkspace = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, seenSince: Schema.Date }),
  Result: SeedKeySchema,
  execute: ({ organizationId, seenSince }) =>
    seedKeysWhere(
      and(eq(member.organizationId, organizationId), gte(device.lastSeenAt, seenSince)),
    ),
});

function seedNames(repositories: readonly string[]): readonly string[] {
  return [...new Set(repositories.map((repository) => repository.toLowerCase()))].toSorted();
}

export function hostWorkspaceSeed(
  key: HostWorkspaceSeedKey,
): HostWorkspaceSeedEffect<Option.Option<HostWorkspaceSeed>> {
  return findSeed(key);
}

export function hostWorkspaceSeedKeyOfMac(
  userId: string,
  deviceId: string,
): HostWorkspaceSeedEffect<Option.Option<HostWorkspaceSeedKey>> {
  return findSeedKeyOfMac({ userId, deviceId });
}

export function hostWorkspaceSeedKeysOfWorkspace(
  organizationId: string,
  seenSince: Date,
): HostWorkspaceSeedEffect<readonly HostWorkspaceSeedKey[]> {
  return findSeedKeysOfWorkspace({ organizationId, seenSince });
}

export interface HostWorkspaceSeedPublished extends HostWorkspaceSeedKey {
  readonly generation: number;
  readonly base: string;
  readonly repositories: readonly string[];
  readonly sizeBytes: number;
  readonly imageDigest: string;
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

export function recordHostWorkspaceSeedImage(
  key: HostWorkspaceSeedKey,
  base: string,
  imageDigest: string,
): HostWorkspaceSeedEffect<void> {
  return updateSeedImage({ ...key, base, imageDigest });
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
