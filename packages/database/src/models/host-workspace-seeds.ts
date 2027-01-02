import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { SANDBOX_SEED } from "@repo/features/sandbox-request-wire";
import { and, eq, inArray, isNull, lt, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Duration, Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import { device } from "../schemas/device.js";
import { hostWorkspaceSeedTable } from "../schemas/host-workspace-seed.js";
import { seenSince } from "./device-presence.js";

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

export interface HostWorkspaceSeedFailure {
  readonly repository: string;
  readonly failure: string;
}

const failuresKey = ({ organizationId, deviceId, userId }: HostWorkspaceSeedKey) =>
  `host-workspace-seed-failure:${organizationId}:${deviceId}:${userId}`;

function ownedSeed(key: HostWorkspaceSeedKey) {
  return and(
    eq(hostWorkspaceSeedTable.organizationId, key.organizationId),
    eq(hostWorkspaceSeedTable.deviceId, key.deviceId),
    eq(hostWorkspaceSeedTable.userId, key.userId),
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
            imageDigest: sql`excluded.image_digest`,
            publishedAt: sql`excluded.published_at`,
          },
          setWhere: sql`${eq(hostWorkspaceSeedTable.userId, row.userId)} and ${lt(hostWorkspaceSeedTable.generation, sql`excluded.generation`)}`,
        })
        .returning({ base: hostWorkspaceSeedTable.base }),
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
        .set({ repositories: [], imageDigest: null })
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
        lastSeenAt: device.lastSeenAt,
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
  Request: Schema.Struct({ organizationId: Schema.String }),
  Result: Schema.Struct({ ...SeedKeySchema.fields, lastSeenAt: Schema.Date }),
  execute: ({ organizationId }) =>
    seedKeysWhere(and(eq(member.organizationId, organizationId), isNull(device.awayAt))),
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
  since: Date,
): HostWorkspaceSeedEffect<readonly HostWorkspaceSeedKey[]> {
  return Effect.gen(function* () {
    const macs = yield* findSeedKeysOfWorkspace({ organizationId });

    const online = yield* seenSince(
      macs.map((mac) => ({ ...mac, id: mac.deviceId })),
      since,
    );

    return online.map(({ userId, deviceId }) => ({ userId, deviceId, organizationId }));
  });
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

  return Effect.gen(function* () {
    if (repositories.length > 0) {
      const { use } = yield* Redis;
      yield* use((client) => client.hdel(failuresKey(published), ...repositories));
    }

    const kept = yield* upsertSeed({ ...published, repositories, publishedAt: at });

    return kept.length > 0;
  });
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
  keptFor: Duration.Duration,
): HostWorkspaceSeedEffect<void> {
  return Effect.gen(function* () {
    if (failures.length === 0) return;
    const { use } = yield* Redis;

    const byName = Object.fromEntries(
      failures.map(({ repository, failure }) => [repository.toLowerCase(), { failure }]),
    );

    yield* use((client) =>
      client.hsetex(failuresKey(key), { expiration: { px: Duration.toMillis(keptFor) } }, byName),
    );
  });
}

export function hostWorkspaceSeedFailures(
  key: HostWorkspaceSeedKey,
): HostWorkspaceSeedEffect<readonly HostWorkspaceSeedFailure[]> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;

    const kept = yield* use((client) =>
      client.hgetall<Record<string, { failure: string }>>(failuresKey(key)),
    );

    return Object.entries(kept ?? {})
      .map(([repository, { failure }]) => ({ repository, failure }))
      .toSorted((one, other) => (one.repository < other.repository ? -1 : 1));
  });
}
