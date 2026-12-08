import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Effect, Option } from "effect";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  HOST_SANDBOX_KIND,
  HOST_SANDBOX_STATE,
  hostSandboxTable,
} from "../schemas/host-sandbox.js";

type HostSandboxEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const HostSandboxSchema = Schema.Struct({
  name: Schema.String,
  userId: Schema.String,
  deviceId: Schema.String,
  organizationId: Schema.String,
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

const insertHostSandbox = SqlSchema.void({
  Request: HostSandboxSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(hostSandboxTable)
        .values(row)
        .onConflictDoNothing({ target: hostSandboxTable.name }),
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

export function recordHostSandbox(row: HostSandbox): HostSandboxEffect<void> {
  return insertHostSandbox(row);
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
