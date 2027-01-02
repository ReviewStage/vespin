import { and, asc, desc, eq, inArray, isNotNull, lte, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { BASE_SNAPSHOT_STATE } from "../base-snapshot-vocabulary.js";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  type StoreFailure,
} from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import { baseSnapshotTable } from "../schemas/base-snapshot.js";
import type { SandboxHome } from "./agent-session-sandboxes.js";

const PRODUCTION_NAMESPACE = "";

type BaseSnapshotEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const keySchema = Schema.Struct({
  provider: Schema.String,
  namespace: Schema.String,
  provisionHash: Schema.String,
  vcpus: Schema.Number,
});

export type BaseSnapshotKey = typeof keySchema.Type;

const readySchema = Schema.Struct({
  provider: Schema.String,
  namespace: Schema.String,
  provisionHash: Schema.String,
  vcpus: Schema.Number,
  snapshotId: Schema.String,
});

export type ReadyBaseSnapshot = typeof readySchema.Type;

const keyIs = (key: BaseSnapshotKey) =>
  and(
    eq(baseSnapshotTable.provider, key.provider),
    eq(baseSnapshotTable.namespace, key.namespace),
    eq(baseSnapshotTable.provisionHash, key.provisionHash),
    eq(baseSnapshotTable.vcpus, key.vcpus),
  );

const seenStill = (seen: Date | null | undefined) => {
  if (seen === undefined) return sql`true`;

  return seen === null ? sql`false` : eq(baseSnapshotTable.updatedAt, seen);
};

const claimOne = SqlSchema.findAll({
  Request: Schema.Struct({
    key: keySchema,
    now: Schema.Date,
    staleBefore: Schema.Date,
    seen: Schema.optionalKey(Schema.NullOr(Schema.Date)),
  }),
  Result: Schema.Struct({ buildStartedAt: Schema.Date }),
  execute: ({ key, now, staleBefore, seen }) =>
    Database.use((db) =>
      db
        .insert(baseSnapshotTable)
        .values({
          ...key,
          state: BASE_SNAPSHOT_STATE.BUILDING,
          buildStartedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            baseSnapshotTable.provider,
            baseSnapshotTable.namespace,
            baseSnapshotTable.provisionHash,
            baseSnapshotTable.vcpus,
          ],
          set: {
            state: BASE_SNAPSHOT_STATE.BUILDING,
            snapshotId: null,
            failure: null,
            buildStartedAt: now,
            readyAt: null,
            updatedAt: now,
          },
          setWhere: sql`(${inArray(baseSnapshotTable.state, [
            BASE_SNAPSHOT_STATE.EXPIRED,
            BASE_SNAPSHOT_STATE.FAILED,
          ])} or (${eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.BUILDING)} and ${lte(
            baseSnapshotTable.updatedAt,
            staleBefore,
          )})) and ${seenStill(seen)}`,
        })
        .returning({ buildStartedAt: baseSnapshotTable.buildStartedAt }),
    ),
});

const settleOne = SqlSchema.findAll({
  Request: Schema.Struct({
    key: keySchema,
    claimedAt: Schema.Date,
    now: Schema.Date,
    settled: Schema.Union([
      Schema.Struct({ snapshotId: Schema.String }),
      Schema.Struct({ failure: Schema.String }),
    ]),
  }),
  Result: Schema.Struct({ vcpus: Schema.Number }),
  execute: ({ key, claimedAt, now, settled }) =>
    Database.use((db) =>
      db
        .update(baseSnapshotTable)
        .set(
          "failure" in settled
            ? { state: BASE_SNAPSHOT_STATE.FAILED, failure: settled.failure, updatedAt: now }
            : {
                state: BASE_SNAPSHOT_STATE.READY,
                snapshotId: settled.snapshotId,
                readyAt: now,
                updatedAt: now,
              },
        )
        .where(
          and(
            keyIs(key),
            eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.BUILDING),
            eq(baseSnapshotTable.buildStartedAt, claimedAt),
          ),
        )
        .returning({ vcpus: baseSnapshotTable.vcpus }),
    ),
});

const expireOne = SqlSchema.findAll({
  Request: Schema.Struct({
    provider: Schema.String,
    namespace: Schema.String,
    snapshotId: Schema.String,
    now: Schema.Date,
  }),
  Result: keySchema,
  execute: ({ provider, namespace, snapshotId, now }) =>
    Database.use((db) =>
      db
        .update(baseSnapshotTable)
        .set({ state: BASE_SNAPSHOT_STATE.EXPIRED, updatedAt: now })
        .where(
          and(
            eq(baseSnapshotTable.provider, provider),
            eq(baseSnapshotTable.namespace, namespace),
            eq(baseSnapshotTable.snapshotId, snapshotId),
            eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.READY),
          ),
        )
        .returning({
          provider: baseSnapshotTable.provider,
          namespace: baseSnapshotTable.namespace,
          provisionHash: baseSnapshotTable.provisionHash,
          vcpus: baseSnapshotTable.vcpus,
        }),
    ),
});

const borrowable = SqlSchema.findAll({
  Request: Schema.Struct({ provider: Schema.String, snapshotId: Schema.String }),
  Result: Schema.Struct({ provisionHash: Schema.String, vcpus: Schema.Number }),
  execute: ({ provider, snapshotId }) =>
    Database.use((db) =>
      db
        .select({
          provisionHash: baseSnapshotTable.provisionHash,
          vcpus: baseSnapshotTable.vcpus,
        })
        .from(baseSnapshotTable)
        .where(
          and(
            eq(baseSnapshotTable.provider, provider),
            eq(baseSnapshotTable.namespace, PRODUCTION_NAMESPACE),
            eq(baseSnapshotTable.snapshotId, snapshotId),
            eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.READY),
          ),
        ),
    ),
});

const expireBorrowed = SqlSchema.findAll({
  Request: Schema.Struct({ key: keySchema, now: Schema.Date }),
  Result: keySchema,
  execute: ({ key, now }) =>
    Database.use((db) =>
      db
        .insert(baseSnapshotTable)
        .values({
          ...key,
          state: BASE_SNAPSHOT_STATE.EXPIRED,
          buildStartedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning({
          provider: baseSnapshotTable.provider,
          namespace: baseSnapshotTable.namespace,
          provisionHash: baseSnapshotTable.provisionHash,
          vcpus: baseSnapshotTable.vcpus,
        }),
    ),
});

const buildSchema = Schema.Struct({
  state: Schema.Literals(Object.values(BASE_SNAPSHOT_STATE)),
  buildStartedAt: Schema.Date,
  updatedAt: Schema.Date,
  failure: Schema.NullOr(Schema.String),
});

export type BaseSnapshotBuild = typeof buildSchema.Type;

const buildOne = SqlSchema.findOneOption({
  Request: keySchema,
  Result: buildSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          state: baseSnapshotTable.state,
          buildStartedAt: baseSnapshotTable.buildStartedAt,
          updatedAt: baseSnapshotTable.updatedAt,
          failure: baseSnapshotTable.failure,
        })
        .from(baseSnapshotTable)
        .where(keyIs(key))
        .limit(1),
    ),
});

const ownBaseSnapshot = alias(baseSnapshotTable, "own_base_snapshot");

const borrowedFor = (db: DatabaseClient, key: BaseSnapshotKey) =>
  and(
    keyIs({ ...key, namespace: PRODUCTION_NAMESPACE }),
    notExists(
      db
        .select({ vcpus: ownBaseSnapshot.vcpus })
        .from(ownBaseSnapshot)
        .where(
          and(
            eq(ownBaseSnapshot.provider, key.provider),
            eq(ownBaseSnapshot.namespace, key.namespace),
            eq(ownBaseSnapshot.provisionHash, key.provisionHash),
            eq(ownBaseSnapshot.vcpus, key.vcpus),
          ),
        ),
    ),
  );

const chosenOne = SqlSchema.findOneOption({
  Request: keySchema,
  Result: Schema.Struct({ ...readySchema.fields, snapshotId: Schema.NullOr(Schema.String) }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          provider: baseSnapshotTable.provider,
          namespace: baseSnapshotTable.namespace,
          provisionHash: baseSnapshotTable.provisionHash,
          vcpus: baseSnapshotTable.vcpus,
          snapshotId: baseSnapshotTable.snapshotId,
        })
        .from(baseSnapshotTable)
        .where(
          and(
            eq(baseSnapshotTable.provider, key.provider),
            or(eq(baseSnapshotTable.namespace, key.namespace), borrowedFor(db, key)),
            eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.READY),
          ),
        )
        .orderBy(
          desc(
            sql`(${baseSnapshotTable.provisionHash} = ${key.provisionHash} and ${baseSnapshotTable.vcpus} = ${key.vcpus})`,
          ),
          desc(sql`(${baseSnapshotTable.vcpus} = ${key.vcpus})`),
          desc(baseSnapshotTable.readyAt),
        )
        .limit(1),
    ),
});

export function claimBaseSnapshotBuild(
  key: BaseSnapshotKey,
  now: Date,
  staleBefore: Date,
  seen?: Date | null,
): BaseSnapshotEffect<boolean> {
  return Effect.map(
    claimOne(seen === undefined ? { key, now, staleBefore } : { key, now, staleBefore, seen }),
    (rows) => rows.length > 0,
  );
}

export function baseSnapshotBuilt(
  key: BaseSnapshotKey,
  claimedAt: Date,
  now: Date,
  snapshotId: string,
): BaseSnapshotEffect<boolean> {
  return Effect.map(
    settleOne({ key, claimedAt, now, settled: { snapshotId } }),
    (rows) => rows.length > 0,
  );
}

export function baseSnapshotBuildFailed(
  key: BaseSnapshotKey,
  claimedAt: Date,
  now: Date,
  failure: string,
): BaseSnapshotEffect<void> {
  return Effect.asVoid(settleOne({ key, claimedAt, now, settled: { failure } }));
}

export function baseSnapshotBuildOf(
  key: BaseSnapshotKey,
): BaseSnapshotEffect<Option.Option<BaseSnapshotBuild>> {
  return buildOne(key);
}

export function baseSnapshotExpired(
  home: SandboxHome,
  snapshotId: string,
  now: Date,
): BaseSnapshotEffect<readonly BaseSnapshotKey[]> {
  return Effect.gen(function* () {
    const expired = yield* expireOne({ ...home, snapshotId, now });

    if (home.namespace === PRODUCTION_NAMESPACE) return expired;

    const borrowed = yield* Effect.forEach(
      yield* borrowable({ provider: home.provider, snapshotId }),
      (key) => expireBorrowed({ key: { ...home, ...key }, now }),
    );

    return [...expired, ...borrowed.flat()];
  });
}

export function baseSnapshotBorrowable(
  provider: string,
  snapshotId: string,
): BaseSnapshotEffect<boolean> {
  return Effect.map(borrowable({ provider, snapshotId }), (rows) => rows.length > 0);
}

export type ReadyBaseSnapshotRow = RowOf<typeof listReady>;

const listReady = findRows({
  Request: Schema.Struct({ provider: Schema.String, namespace: Schema.String }),
  execute: ({ provider, namespace }) =>
    Database.use((db) =>
      db
        .select({
          provider: baseSnapshotTable.provider,
          namespace: baseSnapshotTable.namespace,
          provisionHash: baseSnapshotTable.provisionHash,
          vcpus: baseSnapshotTable.vcpus,
          snapshotId: sql<string>`${baseSnapshotTable.snapshotId}`,
          readyAt: baseSnapshotTable.readyAt,
          updatedAt: baseSnapshotTable.updatedAt,
        })
        .from(baseSnapshotTable)
        .where(
          and(
            eq(baseSnapshotTable.provider, provider),
            eq(baseSnapshotTable.namespace, namespace),
            eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.READY),
            isNotNull(baseSnapshotTable.snapshotId),
          ),
        )
        .orderBy(
          asc(baseSnapshotTable.vcpus),
          desc(baseSnapshotTable.readyAt),
          desc(baseSnapshotTable.updatedAt),
          desc(baseSnapshotTable.provisionHash),
        ),
    ),
});

const pruneOne = SqlSchema.findAll({
  Request: Schema.Struct({
    key: keySchema,
    snapshotId: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ vcpus: Schema.Number }),
  execute: ({ key, snapshotId, now }) =>
    Database.use((db) =>
      db
        .update(baseSnapshotTable)
        .set({ state: BASE_SNAPSHOT_STATE.EXPIRED, snapshotId: null, updatedAt: now })
        .where(
          and(
            keyIs(key),
            eq(baseSnapshotTable.state, BASE_SNAPSHOT_STATE.READY),
            eq(baseSnapshotTable.snapshotId, snapshotId),
          ),
        )
        .returning({ vcpus: baseSnapshotTable.vcpus }),
    ),
});

export function readyBaseSnapshotFor(
  key: BaseSnapshotKey,
): BaseSnapshotEffect<Option.Option<ReadyBaseSnapshot>> {
  return Effect.map(
    chosenOne(key),
    Option.flatMap(({ snapshotId, ...chosen }) =>
      snapshotId === null ? Option.none() : Option.some({ ...chosen, snapshotId }),
    ),
  );
}

export function readyBaseSnapshotsIn(
  home: SandboxHome,
): BaseSnapshotEffect<readonly ReadyBaseSnapshotRow[]> {
  return listReady(home);
}

export function pruneBaseSnapshot(
  key: BaseSnapshotKey,
  snapshotId: string,
  now: Date,
): BaseSnapshotEffect<boolean> {
  return Effect.map(pruneOne({ key, snapshotId, now }), (rows) => rows.length > 0);
}
