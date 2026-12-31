import {
  DEVICE_ARCH,
  DEVICE_PLATFORM,
  type DeviceArch,
  type DeviceMachine,
  type DevicePlatform,
} from "@repo/features/device-agent-wire";
import { and, asc, eq, exists, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { AccountDatabaseSchema, MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import type { AccountDatabase, DeviceDatabase, MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { jsonMerged } from "../preferences-json.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { device } from "../schemas/device.js";
import { hostPairing } from "../schemas/host-pairing.js";
import { runningTurnIds } from "./abandoned-turns.js";
import { settleGoneDeviceAgentLaunches } from "./device-agent-store.js";
import {
  awayOnceReturned,
  type DeviceRegistration,
  MachineColumnsSchema,
  machineColumns,
  registerDevice,
} from "./device-store.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { markHostSandboxesOnDeviceDeleted, moveHostSandboxes } from "./host-sandboxes.js";

type HostEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const HostCallerSchema = Schema.Struct({
  deviceId: Schema.String,
  userId: Schema.String,
  version: Schema.NullOr(Schema.String),
});

export type HostCaller = typeof HostCallerSchema.Type;

export type HostRow = RowOf<typeof findHosts>;

const KeptSchema = Schema.Struct({ id: Schema.String });

function listed(now: Date) {
  return and(
    isNull(device.removedAt),
    or(
      isNotNull(device.secretHash),
      exists(
        queryBuilder
          .select({ id: hostPairing.id })
          .from(hostPairing)
          .where(and(eq(hostPairing.deviceId, device.id), gt(hostPairing.expiresAt, now))),
      ),
    ),
  );
}

const insertOwnDevice = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    name: Schema.String,
    platform: Schema.Literals(Object.values(DEVICE_PLATFORM)),
    arch: Schema.Literals(Object.values(DEVICE_ARCH)),
    ...MachineColumnsSchema.fields,
    version: Schema.String,
    secretHash: Schema.String,
    now: Schema.Date,
  }),
  Result: KeptSchema,
  execute: ({ userId, id, name, platform, arch, machineId, model, version, secretHash, now }) =>
    Database.use((db) =>
      db
        .insert(device)
        .values({
          id,
          userId,
          name,
          platform,
          arch,
          ...machineColumns({ machineId, model }),
          version,
          secretHash,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: device.id,
          set: {
            ...machineColumns({ machineId, model }),
            version,
            secretHash,
            removedAt: null,
            awayAt: awayOnceReturned(now),
          },
          setWhere: sql`${device.userId} = ${userId}`,
        })
        .returning({ id: device.id }),
    ),
});

const keyOwnDevice = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    id: Schema.String,
    ...MachineColumnsSchema.fields,
    version: Schema.String,
    secretHash: Schema.String,
    now: Schema.Date,
  }),
  Result: KeptSchema,
  execute: ({ db, id, machineId, model, version, secretHash, now }) =>
    db
      .updateOwnDevices(
        {
          ...machineColumns({ machineId, model }),
          version,
          secretHash,
          removedAt: null,
          awayAt: awayOnceReturned(now),
        },
        eq(device.id, id),
      )
      .returning({ id: device.id }),
});

const findHostAgents = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(and(eq(agentTable.userId, userId), eq(agentTable.deviceId, deviceId))),
    ),
});

const findRemoved = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, id: Schema.String }),
  Result: KeptSchema,
  execute: ({ db, id }) =>
    db.selectOwnDevices({ id: device.id }, and(eq(device.id, id), isNotNull(device.removedAt))),
});

const findBySecret = SqlSchema.findOneOption({
  Request: Schema.Struct({ secretHash: Schema.String }),
  Result: HostCallerSchema,
  execute: ({ secretHash }) =>
    Database.use((db) =>
      db
        .select({ deviceId: device.id, userId: device.userId, version: device.version })
        .from(device)
        .where(and(eq(device.secretHash, secretHash), isNull(device.removedAt))),
    ),
});

const writeVersion = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, version: Schema.String }),
  execute: ({ id, version }) =>
    Database.use((db) => db.update(device).set({ version }).where(eq(device.id, id))),
});

const findHosts = findRows({
  Request: Schema.Struct({ db: MemberDatabaseSchema, now: Schema.Date }),
  execute: ({ db, now }) =>
    db
      .selectOwnDevices(
        {
          id: device.id,
          name: device.name,
          platform: device.platform,
          machineId: device.machineId,
          model: device.model,
          lastSeenAt: device.lastSeenAt,
          version: device.version,
          home: device.home,
          setup: device.setup,
          setupFailure: device.setupFailure,
          update: device.updatePhase,
          updateFailure: device.updateFailure,
        },
        listed(now),
      )
      .orderBy(asc(device.name), asc(device.id)),
});

const stampRemoved = SqlSchema.findAll({
  Request: Schema.Struct({ db: AccountDatabaseSchema, id: Schema.String, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ db, id, now }) =>
    db
      .updateOwnDevices({ removedAt: now, secretHash: null }, and(eq(device.id, id), listed(now)))
      .returning(TXID_RETURNING),
});

const findJoining = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: AccountDatabaseSchema, id: Schema.String }),
  Result: Schema.Struct({ joining: Schema.Boolean }),
  execute: ({ db, id }) =>
    db.selectOwnDevices({ joining: sql<boolean>`${device.home} is null` }, eq(device.id, id)),
});

const findMacMachine = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  Result: Schema.Struct({ machineId: Schema.String }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({ machineId: device.machineId })
        .from(device)
        .where(
          and(
            eq(device.id, id),
            eq(device.userId, userId),
            eq(device.platform, DEVICE_PLATFORM.DARWIN),
            isNotNull(device.machineId),
            isNull(device.removedAt),
          ),
        ),
    ),
});

const stampFolded = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    machineId: Schema.String,
    now: Schema.Date,
  }),
  Result: KeptSchema,
  execute: ({ userId, id, machineId, now }) =>
    Database.use((db) =>
      db
        .update(device)
        .set({ removedAt: now, secretHash: null })
        .where(
          and(
            eq(device.userId, userId),
            eq(device.machineId, machineId),
            eq(device.platform, DEVICE_PLATFORM.DARWIN),
            ne(device.id, id),
            listed(now),
          ),
        )
        .returning({ id: device.id }),
    ),
});

const FoldSchema = Schema.Struct({
  userId: Schema.String,
  from: Schema.Array(Schema.String),
  to: Schema.String,
});

const moveAgents = SqlSchema.findAll({
  Request: FoldSchema,
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, from, to }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ deviceId: to, runnerTokenHash: null })
        .where(and(eq(agentTable.userId, userId), inArray(agentTable.deviceId, [...from])))
        .returning({ conversationId: agentTable.conversationId }),
    ),
});

const retireRunners = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ runnerTokenHash: null })
        .where(and(eq(agentTable.userId, userId), eq(agentTable.deviceId, deviceId))),
    ),
});

const movePick = SqlSchema.void({
  Request: FoldSchema,
  execute: ({ userId, from, to }) =>
    Database.use((db) =>
      db
        .update(user)
        .set({ preferences: jsonMerged(user.preferences, [], { runsOnDeviceId: to }) })
        .where(
          and(
            eq(user.id, userId),
            inArray(sql`${user.preferences} ->> 'runsOnDeviceId'`, [...from]),
          ),
        ),
    ),
});

export interface FoldedAgent {
  readonly conversationId: string;
  readonly runningTurnIds: readonly string[];
}

const folded = (userId: string, id: string) =>
  Effect.gen(function* () {
    const machine = yield* findMacMachine({ userId, id });

    if (Option.isNone(machine)) return [];
    const now = yield* DateTime.nowAsDate;
    const { machineId } = machine.value;
    const removed = yield* stampFolded({ userId, id, machineId, now });

    if (removed.length === 0) return [];
    const fold = { userId, from: removed.map((row) => row.id), to: id };
    const moved = yield* moveAgents(fold);
    yield* movePick(fold);
    yield* moveHostSandboxes(userId, fold.from, id);
    yield* settleGoneDeviceAgentLaunches(userId, fold.from);

    return yield* Effect.forEach(moved, ({ conversationId }) =>
      Effect.map(runningTurnIds(conversationId), (ids) => ({
        conversationId,
        runningTurnIds: ids,
      })),
    );
  });

function underJoinLock<A>(userId: string, work: HostEffect<A>): HostEffect<A> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    transactionArmingDueChecks(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${userId}, 3))`;

        return yield* work;
      }),
    ),
  );
}

export interface OwnEnrollment extends DeviceMachine {
  readonly id: string;
  readonly version: string;
  readonly secretHash: string;
  readonly machine?: {
    readonly name: string;
    readonly platform: DevicePlatform;
    readonly arch: DeviceArch;
  };
}

export function enrollOwnDevice(
  db: MemberDatabase,
  enrollment: OwnEnrollment,
): HostEffect<Option.Option<readonly FoldedAgent[]>> {
  const { machine, ...key } = enrollment;
  const { userId } = db;

  return underJoinLock(
    userId,
    Effect.gen(function* () {
      const now = yield* DateTime.nowAsDate;

      const kept =
        machine === undefined
          ? yield* keyOwnDevice({ db, ...key, now })
          : yield* insertOwnDevice({ userId, ...key, ...machine, now });

      if (kept.length === 0) return Option.none();

      return Option.some(yield* folded(userId, enrollment.id));
    }),
  );
}

export function registerHost(
  db: DeviceDatabase,
  registered: { readonly id: string; readonly name: string } & DeviceRegistration,
): HostEffect<Option.Option<readonly FoldedAgent[]>> {
  const { userId } = db;

  return underJoinLock(
    userId,
    Effect.gen(function* () {
      const standing = yield* findJoining({ db, id: registered.id });

      if (Option.isNone(standing)) return Option.none();

      if (!(yield* registerDevice(userId, registered))) return Option.none();

      return Option.some(standing.value.joining ? yield* folded(userId, registered.id) : []);
    }),
  );
}

export function hostBySecret(secretHash: string): HostEffect<Option.Option<HostCaller>> {
  return findBySecret({ secretHash });
}

export function recordHostVersion(id: string, version: string): HostEffect<void> {
  return writeVersion({ id, version });
}

export function hostsOf(db: MemberDatabase): HostEffect<readonly HostRow[]> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => findHosts({ db, now }));
}

export function removeHost(db: AccountDatabase, id: string): HostEffect<string | undefined> {
  const { userId } = db;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const [removed] = yield* stampRemoved({ db, id, now });

        if (removed === undefined) return undefined;
        yield* retireRunners({ userId, deviceId: id });
        yield* markHostSandboxesOnDeviceDeleted(userId, id);
        yield* settleGoneDeviceAgentLaunches(userId, [id]);

        return removed.txid;
      }),
    ),
  );
}

export function hostAgentConversations(
  db: AccountDatabase,
  deviceId: string,
): HostEffect<readonly string[]> {
  return Effect.map(findHostAgents({ userId: db.userId, deviceId }), (rows) =>
    rows.map((row) => row.conversationId),
  );
}

export function hostRemoved(db: MemberDatabase, id: string): HostEffect<boolean> {
  return Effect.map(findRemoved({ db, id }), (rows) => rows.length > 0);
}
