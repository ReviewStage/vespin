import { DEVICE_ARCH, DEVICE_CAPABILITY, type DeviceArch } from "@repo/features/device-agent-wire";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { device } from "../schemas/device.js";
import {
  HOST_SANDBOX_KIND,
  HOST_SANDBOX_STATE,
  type HostSandboxState,
  hostSandboxTable,
} from "../schemas/host-sandbox.js";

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

const setLastUsed = SqlSchema.findAll({
  Request: Schema.Struct({ name: Schema.String, at: Schema.Date }),
  Result: NamedSchema,
  execute: ({ name, at }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ lastUsedAt: at })
        .where(and(eq(hostSandboxTable.name, name), notDeleted))
        .returning({ name: hostSandboxTable.name }),
    ),
});

const setTags = SqlSchema.void({
  Request: Schema.Struct({
    name: Schema.String,
    tags: Schema.Record(Schema.String, Schema.String),
  }),
  execute: ({ name, tags }) =>
    Database.use((db) =>
      db.update(hostSandboxTable).set({ tags }).where(eq(hostSandboxTable.name, name)),
    ),
});

const setCredentials = SqlSchema.void({
  Request: Schema.Struct({ name: Schema.String, sealed: Schema.String }),
  execute: ({ name, sealed }) =>
    Database.use((db) =>
      db
        .update(hostSandboxTable)
        .set({ sealedCredentials: sealed })
        .where(and(eq(hostSandboxTable.name, name), notDeleted)),
    ),
});

const findCredentials = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ sealed: Schema.String }),
  execute: (name) =>
    Database.use((db) =>
      db
        .select({ sealed: sql<string>`${hostSandboxTable.sealedCredentials}` })
        .from(hostSandboxTable)
        .where(
          and(
            eq(hostSandboxTable.name, name),
            notDeleted,
            sql`${hostSandboxTable.sealedCredentials} is not null`,
          ),
        ),
    ),
});

const findOfWorkspace = SqlSchema.findAll({
  Request: Schema.String,
  Result: NamedSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ name: hostSandboxTable.name })
        .from(hostSandboxTable)
        .where(and(eq(hostSandboxTable.organizationId, organizationId), notDeleted)),
    ),
});

const HostMachineSchema = Schema.Struct({
  arch: Schema.Literals(Object.values(DEVICE_ARCH)),
  runsVms: Schema.Boolean,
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
          runsVms: sql<boolean>`${DEVICE_CAPABILITY.RUNS_VMS} = any(${device.capabilities})`,
          lastSeenAt: device.lastSeenAt,
        })
        .from(device)
        .where(and(eq(device.id, deviceId), eq(device.userId, userId), isNull(device.removedAt))),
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

const findOnDevice = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, deviceId: Schema.String }),
  Result: HostSandboxSchema,
  execute: ({ userId, deviceId }) =>
    Database.use((db) =>
      db
        .select(HOST_SANDBOX_COLUMNS)
        .from(hostSandboxTable)
        .where(and(eq(hostSandboxTable.userId, userId), eq(hostSandboxTable.deviceId, deviceId)))
        .orderBy(hostSandboxTable.name),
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

export function recordHostSandboxArch(name: string, arch: DeviceArch): HostSandboxEffect<void> {
  return setArch({ name, arch });
}

export function touchHostSandbox(name: string, at: Date): HostSandboxEffect<boolean> {
  return Effect.map(setLastUsed({ name, at }), (rows) => rows.length > 0);
}

export function retagHostSandbox(
  name: string,
  tags: Readonly<Record<string, string>>,
): HostSandboxEffect<void> {
  return setTags({ name, tags });
}

export function keepHostSandboxCredentials(name: string, sealed: string): HostSandboxEffect<void> {
  return setCredentials({ name, sealed });
}

export function hostSandboxCredentials(name: string): HostSandboxEffect<Option.Option<string>> {
  return Effect.map(
    findCredentials(name),
    Option.map(({ sealed }) => sealed),
  );
}

export function hostSandboxesOfWorkspace(
  organizationId: string,
): HostSandboxEffect<readonly string[]> {
  return Effect.map(findOfWorkspace(organizationId), (rows) => rows.map(({ name }) => name));
}

export function hostMachineOf(
  userId: string,
  deviceId: string,
): HostSandboxEffect<Option.Option<HostMachine>> {
  return findMachine({ userId, deviceId });
}

export function hostSandboxNamed(name: string): HostSandboxEffect<Option.Option<HostSandbox>> {
  return findNamed(name);
}

export function hostSandboxesTagged(
  tag: string,
  value: string,
): HostSandboxEffect<readonly HostSandbox[]> {
  return findTagged({ tag, value });
}

export function hostSandboxesOnDevice(
  userId: string,
  deviceId: string,
): HostSandboxEffect<readonly HostSandbox[]> {
  return findOnDevice({ userId, deviceId });
}
