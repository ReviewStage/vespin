import {
  DEVICE_ARCH,
  DEVICE_CAPABILITY,
  DEVICE_VMS_UNAVAILABLE,
  type DeviceArch,
} from "@repo/features/device-agent-wire";
import { readingUnknownAs, SANDBOX_PROVIDER } from "@repo/wire";
import { and, eq, inArray, isNotNull, isNull, lt, ne, not, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { DeviceDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { DeviceDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { device } from "../schemas/device.js";
import {
  HOST_SANDBOX_KIND,
  HOST_SANDBOX_STATE,
  type HostSandboxState,
  hostSandboxTable,
} from "../schemas/host-sandbox.js";
import { seenSince, withLatestBeat } from "./device-presence.js";

type HostSandboxEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const HostSandboxSchema = Schema.Struct({
  name: Schema.String,
  userId: Schema.String,
  deviceId: Schema.String,
  organizationId: Schema.NullOr(Schema.String),
  kind: Schema.Literals(Object.values(HOST_SANDBOX_KIND)),
  tags: Schema.Record(Schema.String, Schema.String),
  imageDigest: Schema.String,
  arch: Schema.Literals(Object.values(DEVICE_ARCH)),
  desiredState: Schema.Literals(Object.values(HOST_SANDBOX_STATE)),
  lastUsedAt: Schema.Date,
  startedAt: Schema.Date,
  session: Schema.NullOr(Schema.String),
});

export type HostSandbox = typeof HostSandboxSchema.Type;

const HOST_SANDBOX_COLUMNS = {
  name: hostSandboxTable.name,
  userId: hostSandboxTable.userId,
  deviceId: hostSandboxTable.deviceId,
  organizationId: hostSandboxTable.organizationId,
  kind: hostSandboxTable.kind,
  tags: hostSandboxTable.tags,
  imageDigest: hostSandboxTable.imageDigest,
  arch: hostSandboxTable.arch,
  desiredState: hostSandboxTable.desiredState,
  lastUsedAt: hostSandboxTable.lastUsedAt,
  startedAt: hostSandboxTable.startedAt,
  session: hostSandboxTable.session,
};

const notDeleted = ne(hostSandboxTable.desiredState, HOST_SANDBOX_STATE.DELETED);

const insertHostSandbox = SqlSchema.findAll({
  Request: HostSandboxSchema,
  Result: Schema.Struct({ name: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(hostSandboxTable)
        .values(row)
        .onConflictDoUpdate({
          target: hostSandboxTable.name,
          set: row,
          setWhere: eq(hostSandboxTable.desiredState, HOST_SANDBOX_STATE.DELETED),
        })
        .returning({ name: hostSandboxTable.name }),
    ),
});

const NamedSchema = Schema.Struct({ name: Schema.String });

const setWanted = SqlSchema.findAll({
  Request: Schema.Struct({
    name: Schema.String,
    state: Schema.Literals(Object.values(HOST_SANDBOX_STATE)),
  }),
  Result: NamedSchema,
  execute: ({ name, state }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ desiredState: state })
        .where(and(eq(hostSandboxTable.name, name), notDeleted))
        .returning({ name: hostSandboxTable.name }),
    ),
});

const setStarted = SqlSchema.findAll({
  Request: Schema.Struct({
    name: Schema.String,
    at: Schema.Date,
    session: Schema.NullOr(Schema.String),
  }),
  Result: NamedSchema,
  execute: ({ name, at, session }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ desiredState: HOST_SANDBOX_STATE.RUNNING, startedAt: at, lastUsedAt: at, session })
        .where(and(eq(hostSandboxTable.name, name), notDeleted))
        .returning({ name: hostSandboxTable.name }),
    ),
});

const setRunning = SqlSchema.findAll({
  Request: Schema.Struct({ name: Schema.String, at: Schema.Date }),
  Result: NamedSchema,
  execute: ({ name, at }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ desiredState: HOST_SANDBOX_STATE.RUNNING, lastUsedAt: at })
        .where(and(eq(hostSandboxTable.name, name), notDeleted))
        .returning({ name: hostSandboxTable.name }),
    ),
});

const refreshSession = SqlSchema.findAll({
  Request: Schema.Struct({
    name: Schema.String,
    from: Schema.String,
    to: Schema.String,
  }),
  Result: NamedSchema,
  execute: ({ name, from, to }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ session: to })
        .where(
          and(
            eq(hostSandboxTable.name, name),
            eq(hostSandboxTable.session, from),
            eq(hostSandboxTable.desiredState, HOST_SANDBOX_STATE.RUNNING),
          ),
        )
        .returning({ name: hostSandboxTable.name }),
    ),
});

const setArch = SqlSchema.void({
  Request: Schema.Struct({
    name: Schema.String,
    arch: Schema.Literals(Object.values(DEVICE_ARCH)),
  }),
  execute: ({ name, arch }) =>
    Database.use((db) =>
      db.update(hostSandboxTable).set({ arch }).where(eq(hostSandboxTable.name, name)),
    ),
});

const deviceRunsVms = sql<boolean>`${DEVICE_CAPABILITY.RUNS_VMS} = any(${device.capabilities})`;

const deviceRefusesVms = sql<boolean>`${device.vmsUnavailable} is not null`;

export const deviceTakesVmRequests = and(deviceRunsVms, not(deviceRefusesVms));

const HostMachineSchema = Schema.Struct({
  arch: Schema.Literals(Object.values(DEVICE_ARCH)),
  runsVms: Schema.Boolean,
  refusesVms: Schema.Boolean,
  vmsUnavailable: readingUnknownAs(
    Schema.NullOr(Schema.Literals(Object.values(DEVICE_VMS_UNAVAILABLE))),
    null,
  ),
  seeds: Schema.Boolean,
  lastSeenAt: Schema.Date,
});

type HostMachine = typeof HostMachineSchema.Type;

const findMachine = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: HostMachineSchema,
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select({
          arch: device.arch,
          runsVms: deviceRunsVms,
          refusesVms: deviceRefusesVms,
          seeds: sql<boolean>`${DEVICE_CAPABILITY.VM_SEEDS} = any(${device.capabilities})`,
          vmsUnavailable: device.vmsUnavailable,
          lastSeenAt: device.lastSeenAt,
        })
        .from(device)
        .where(and(eq(device.id, deviceId), eq(device.userId, userId), isNull(device.removedAt))),
    ),
});

const setDeletedOnDevice = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ desiredState: HOST_SANDBOX_STATE.DELETED })
        .where(
          and(
            eq(hostSandboxTable.userId, userId),
            eq(hostSandboxTable.deviceId, deviceId),
            notDeleted,
          ),
        ),
    ),
});

const setDevice = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    from: Schema.Array(Schema.String),
    to: Schema.String,
  }),
  execute: ({ userId, from, to }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ deviceId: to })
        .where(
          and(eq(hostSandboxTable.userId, userId), inArray(hostSandboxTable.deviceId, [...from])),
        ),
    ),
});

const findNamed = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: HostSandboxSchema,
  execute: (name) =>
    Database.use((db) =>
      db.select(HOST_SANDBOX_COLUMNS).from(hostSandboxTable).where(eq(hostSandboxTable.name, name)),
    ),
});

const HostSandboxWantedSchema = Schema.Struct({
  name: Schema.String,
  desiredState: Schema.Literals(Object.values(HOST_SANDBOX_STATE)),
});

export type HostSandboxWanted = typeof HostSandboxWantedSchema.Type;

const findWantedOnDevice = SqlSchema.findAll({
  Request: Schema.Struct({ db: DeviceDatabaseSchema, names: Schema.Array(Schema.String) }),
  Result: HostSandboxWantedSchema,
  execute: ({ db, names }) =>
    db
      .selectHostSandboxes(
        { name: hostSandboxTable.name, desiredState: hostSandboxTable.desiredState },
        inArray(hostSandboxTable.name, [...names]),
      )
      .orderBy(hostSandboxTable.name),
});

const findTagged = SqlSchema.findAll({
  Request: Schema.Struct({ tag: Schema.String, value: Schema.String }),
  Result: HostSandboxSchema,
  execute: ({ tag, value }) =>
    Database.use((db) =>
      db
        .select(HOST_SANDBOX_COLUMNS)
        .from(hostSandboxTable)
        .where(
          and(
            sql`${hostSandboxTable.tags} @> ${JSON.stringify({ [tag]: value })}::jsonb`,
            notDeleted,
          ),
        ),
    ),
});

const findStandingOf = SqlSchema.findAll({
  Request: Schema.String,
  Result: HostSandboxSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(HOST_SANDBOX_COLUMNS)
        .from(hostSandboxTable)
        .where(and(eq(hostSandboxTable.userId, userId), notDeleted))
        .orderBy(hostSandboxTable.name),
    ),
});

const setUsed = SqlSchema.findAll({
  Request: Schema.Struct({ name: Schema.String, at: Schema.Date }),
  Result: NamedSchema,
  execute: ({ name, at }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({
          lastUsedAt: sql`greatest(${hostSandboxTable.lastUsedAt}, ${at.toISOString()}::timestamptz)`,
        })
        .where(
          and(
            eq(hostSandboxTable.name, name),
            eq(hostSandboxTable.desiredState, HOST_SANDBOX_STATE.RUNNING),
          ),
        )
        .returning({ name: hostSandboxTable.name }),
    ),
});

const findIdle = SqlSchema.findAll({
  Request: Schema.Struct({ before: Schema.Date, limit: Schema.Number }),
  Result: Schema.Struct({
    sandbox: HostSandboxSchema,
    host: Schema.Struct({ id: Schema.String, userId: Schema.String, lastSeenAt: Schema.Date }),
  }),
  execute: ({ before, limit }) =>
    Database.use((db) =>
      db
        .select({
          sandbox: HOST_SANDBOX_COLUMNS,
          host: { id: device.id, userId: device.userId, lastSeenAt: device.lastSeenAt },
        })
        .from(hostSandboxTable)
        .innerJoin(device, eq(device.id, hostSandboxTable.deviceId))
        .where(
          and(
            eq(hostSandboxTable.desiredState, HOST_SANDBOX_STATE.RUNNING),
            lt(hostSandboxTable.lastUsedAt, before),
            isNull(device.removedAt),
            isNull(device.awayAt),
            deviceTakesVmRequests,
          ),
        )
        .orderBy(hostSandboxTable.lastUsedAt)
        .limit(limit),
    ),
});

const claimIdle = SqlSchema.findAll({
  Request: Schema.Struct({ name: Schema.String, before: Schema.Date }),
  Result: NamedSchema,
  execute: ({ name, before }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ desiredState: HOST_SANDBOX_STATE.STOPPED })
        .where(
          and(
            eq(hostSandboxTable.name, name),
            eq(hostSandboxTable.desiredState, HOST_SANDBOX_STATE.RUNNING),
            lt(hostSandboxTable.lastUsedAt, before),
          ),
        )
        .returning({ name: hostSandboxTable.name }),
    ),
});

const setInRun = SqlSchema.findAll({
  Request: Schema.Struct({
    name: Schema.String,
    startedAt: Schema.Date,
    from: Schema.Literals(Object.values(HOST_SANDBOX_STATE)),
    to: Schema.Literals(Object.values(HOST_SANDBOX_STATE)),
  }),
  Result: NamedSchema,
  execute: ({ name, startedAt, from, to }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ desiredState: to })
        .where(
          and(
            eq(hostSandboxTable.name, name),
            eq(hostSandboxTable.desiredState, from),
            eq(hostSandboxTable.startedAt, startedAt),
          ),
        )
        .returning({ name: hostSandboxTable.name }),
    ),
});

const RunSchema = Schema.Struct({
  desiredState: Schema.Literals(Object.values(HOST_SANDBOX_STATE)),
  startedAt: Schema.Date,
});

const findRunLocked = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: RunSchema,
  execute: (name) =>
    Database.use((db) =>
      db
        .select({
          desiredState: hostSandboxTable.desiredState,
          startedAt: hostSandboxTable.startedAt,
        })
        .from(hostSandboxTable)
        .where(eq(hostSandboxTable.name, name))
        .for("update"),
    ),
});

const setRunBegun = SqlSchema.void({
  Request: Schema.Struct({ name: Schema.String, at: Schema.Date }),
  execute: ({ name, at }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ startedAt: at })
        .where(and(eq(hostSandboxTable.name, name), notDeleted)),
    ),
});

const HostAgentSchema = Schema.Struct({
  userId: Schema.String,
  deviceId: Schema.String,
  organizationId: Schema.NullOr(Schema.String),
});

type HostAgent = typeof HostAgentSchema.Type;

const findHostAgent = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: HostAgentSchema,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({
          userId: agentTable.userId,
          deviceId: sql<string>`${agentTable.deviceId}`,
          organizationId: agentTable.organizationId,
        })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            isNotNull(agentTable.userId),
            eq(agentTable.sandboxProvider, SANDBOX_PROVIDER.HOST),
            isNotNull(agentTable.deviceId),
            isNull(agentTable.archivedAt),
          ),
        ),
    ),
});

export function recordHostSandbox(row: HostSandbox): HostSandboxEffect<boolean> {
  return Effect.map(insertHostSandbox(row), (rows) => rows.length > 0);
}

export function markHostSandboxWanted(
  name: string,
  state: HostSandboxState,
): HostSandboxEffect<boolean> {
  return Effect.map(setWanted({ name, state }), (rows) => rows.length > 0);
}

export function markHostSandboxStarted(
  name: string,
  at: Date,
  session: string | null,
): HostSandboxEffect<boolean> {
  return Effect.map(setStarted({ name, at, session }), (rows) => rows.length > 0);
}

export function markHostSandboxRunning(name: string, at: Date): HostSandboxEffect<boolean> {
  return Effect.map(setRunning({ name, at }), (rows) => rows.length > 0);
}

export function refreshHostSandboxSession(
  name: string,
  from: string,
  to: string,
): HostSandboxEffect<boolean> {
  return Effect.map(refreshSession({ name, from, to }), (rows) => rows.length > 0);
}

export function recordHostSandboxArch(name: string, arch: DeviceArch): HostSandboxEffect<void> {
  return setArch({ name, arch });
}

export function hostMachineOf(
  userId: string,
  deviceId: string,
): HostSandboxEffect<Option.Option<HostMachine>> {
  return Effect.gen(function* () {
    const machine = yield* findMachine({ userId, deviceId });

    const [seen] = yield* withLatestBeat(
      Option.toArray(machine).map((row) => ({ ...row, userId, id: deviceId })),
    );

    return Option.fromNullishOr(seen);
  });
}

export function hostSandboxNamed(name: string): HostSandboxEffect<Option.Option<HostSandbox>> {
  return findNamed(name);
}

export function hostAgentOf(agentId: string): HostSandboxEffect<Option.Option<HostAgent>> {
  return findHostAgent(agentId);
}

export function hostSandboxesTagged(
  tag: string,
  value: string,
): HostSandboxEffect<readonly HostSandbox[]> {
  return findTagged({ tag, value });
}

export function standingHostSandboxesOf(userId: string): HostSandboxEffect<readonly HostSandbox[]> {
  return findStandingOf(userId);
}

export function markHostSandboxUsed(name: string, at: Date): HostSandboxEffect<boolean> {
  return Effect.map(setUsed({ name, at }), (rows) => rows.length > 0);
}

export function claimIdleHostSandbox(name: string, before: Date): HostSandboxEffect<boolean> {
  return Effect.map(claimIdle({ name, before }), (rows) => rows.length > 0);
}

export function markHostSandboxStoppedInRun(
  name: string,
  startedAt: Date,
): HostSandboxEffect<boolean> {
  return Effect.map(
    setInRun({ name, startedAt, from: HOST_SANDBOX_STATE.RUNNING, to: HOST_SANDBOX_STATE.STOPPED }),
    (rows) => rows.length > 0,
  );
}

export function reopenHostSandboxIdleClaim(
  name: string,
  startedAt: Date,
): HostSandboxEffect<boolean> {
  return Effect.map(
    setInRun({ name, startedAt, from: HOST_SANDBOX_STATE.STOPPED, to: HOST_SANDBOX_STATE.RUNNING }),
    (rows) => rows.length > 0,
  );
}

export function lockedHostSandboxRun(
  name: string,
): HostSandboxEffect<Option.Option<typeof RunSchema.Type>> {
  return findRunLocked(name);
}

export function beginHostSandboxRun(name: string, at: Date): HostSandboxEffect<void> {
  return setRunBegun({ name, at });
}

export function idleHostSandboxes(
  before: Date,
  since: Date,
  limit: number,
): HostSandboxEffect<readonly HostSandbox[]> {
  return Effect.gen(function* () {
    const idle = yield* findIdle({ before, limit });

    const online = yield* seenSince(
      idle.map(({ sandbox, host }) => ({ ...host, sandbox })),
      since,
    );

    return online.map(({ sandbox }) => sandbox);
  });
}

export function hostSandboxesWantedOn(
  db: DeviceDatabase,
  names: readonly string[],
): HostSandboxEffect<readonly HostSandboxWanted[]> {
  return names.length === 0 ? Effect.succeed([]) : findWantedOnDevice({ db, names });
}

export function markHostSandboxesOnDeviceDeleted(
  userId: string,
  deviceId: string,
): HostSandboxEffect<void> {
  return setDeletedOnDevice({ userId, deviceId });
}

export function moveHostSandboxes(
  userId: string,
  from: readonly string[],
  to: string,
): HostSandboxEffect<void> {
  return setDevice({ userId, from, to });
}
