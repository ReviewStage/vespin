import {
  PUSH_FAILURE_REASON_MAX_CHARS,
  type PushDeviceStatusAnswer,
  type PushEnvironment,
  type PushNotify,
  pushEnvironmentSchema,
  pushNotifySchema,
} from "@repo/features/push-device-wire";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { pushDevice } from "../schemas/push-device.js";
import { InstantColumnSchema } from "./columns.js";
import { forgetPhones, type OwnedPhone } from "./live-activity-state.js";

type PushDeviceEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface PushDeviceToken {
  readonly token: string;
  readonly environment: PushEnvironment;
}

export interface PushDeviceRegistration extends PushDeviceToken {
  readonly bundleId: string;
  readonly apiVersion?: number;
}

const TokenKeySchema = Schema.Struct({
  token: Schema.String,
  environment: pushEnvironmentSchema,
});

const PushDeviceSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  token: Schema.String,
  environment: pushEnvironmentSchema,
  bundleId: Schema.String,
  createdAt: InstantColumnSchema,
  lastSeenAt: InstantColumnSchema,
  apiVersion: Schema.NullOr(Schema.Number),
  notify: pushNotifySchema,
});

const PushDeviceStandingSchema = Schema.Struct({
  notify: pushNotifySchema,
  lastDeliveredAt: Schema.NullOr(InstantColumnSchema),
  failingSince: Schema.NullOr(InstantColumnSchema),
  failureReason: Schema.NullOr(Schema.String),
});

export type PushDevice = typeof PushDeviceSchema.Type;

const PUSH_DEVICE_COLUMNS = {
  id: pushDevice.id,
  userId: pushDevice.userId,
  token: pushDevice.token,
  environment: pushDevice.environment,
  bundleId: pushDevice.bundleId,
  createdAt: pushDevice.createdAt,
  lastSeenAt: pushDevice.lastSeenAt,
  apiVersion: pushDevice.apiVersion,
  notify: pushDevice.notify,
};

const atToken = ({ token, environment }: PushDeviceToken) =>
  and(eq(pushDevice.environment, environment), eq(pushDevice.token, token));

const ownDevice = (userId: string, key: PushDeviceToken) =>
  and(eq(pushDevice.userId, userId), atToken(key));

const keptByOwner = (userId: string, token: PgColumn) =>
  sql`case when ${pushDevice.userId} = ${userId} then ${token} end`;

const PHONE_COLUMNS = { pushDeviceId: pushDevice.id, userId: pushDevice.userId };

const PhoneSchema = Schema.Struct({ pushDeviceId: Schema.String, userId: Schema.String });

const upsertDevice = SqlSchema.void({
  Request: Schema.Struct({
    ...TokenKeySchema.fields,
    userId: Schema.String,
    bundleId: Schema.String,
    apiVersion: Schema.NullOr(Schema.Number),
    now: Schema.Date,
  }),
  execute: ({ userId, token, environment, bundleId, apiVersion, now }) =>
    Database.use((db) =>
      db
        .insert(pushDevice)
        .values({
          userId,
          token,
          environment,
          bundleId,
          apiVersion,
          createdAt: now,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [pushDevice.environment, pushDevice.token],
          set: {
            userId,
            bundleId,
            apiVersion,
            lastSeenAt: now,
            liveActivityStartToken: keptByOwner(userId, pushDevice.liveActivityStartToken),
            liveActivityToken: keptByOwner(userId, pushDevice.liveActivityToken),
          },
        }),
    ),
});

const findMovedPhone = SqlSchema.findAll({
  Request: Schema.Struct({ ...TokenKeySchema.fields, userId: Schema.String }),
  Result: PhoneSchema,
  execute: ({ userId, token, environment }) =>
    Database.use((db) =>
      db
        .select(PHONE_COLUMNS)
        .from(pushDevice)
        .where(and(atToken({ token, environment }), ne(pushDevice.userId, userId))),
    ),
});

const deleteOwnDevice = SqlSchema.findAll({
  Request: Schema.Struct({ ...TokenKeySchema.fields, userId: Schema.String }),
  Result: PhoneSchema,
  execute: ({ userId, token, environment }) =>
    Database.use((db) =>
      db
        .delete(pushDevice)
        .where(ownDevice(userId, { token, environment }))
        .returning(PHONE_COLUMNS),
    ),
});

const deleteDeviceByToken = SqlSchema.findAll({
  Request: TokenKeySchema,
  Result: PhoneSchema,
  execute: ({ token, environment }) =>
    Database.use((db) =>
      db.delete(pushDevice).where(atToken({ token, environment })).returning(PHONE_COLUMNS),
    ),
});

const findDevices = SqlSchema.findAll({
  Request: Schema.String,
  Result: PushDeviceSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(PUSH_DEVICE_COLUMNS)
        .from(pushDevice)
        .where(eq(pushDevice.userId, userId))
        .orderBy(desc(pushDevice.lastSeenAt), desc(pushDevice.id)),
    ),
});

const findOwnStanding = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...TokenKeySchema.fields, userId: Schema.String }),
  Result: PushDeviceStandingSchema,
  execute: ({ userId, token, environment }) =>
    Database.use((db) =>
      db
        .select({
          notify: pushDevice.notify,
          lastDeliveredAt: pushDevice.lastDeliveredAt,
          failingSince: pushDevice.failingSince,
          failureReason: pushDevice.failureReason,
        })
        .from(pushDevice)
        .where(ownDevice(userId, { token, environment })),
    ),
});

const updateOwnNotify = SqlSchema.findAll({
  Request: Schema.Struct({
    ...TokenKeySchema.fields,
    userId: Schema.String,
    notify: pushNotifySchema,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, token, environment, notify }) =>
    Database.use((db) =>
      db
        .update(pushDevice)
        .set({ notify })
        .where(ownDevice(userId, { token, environment }))
        .returning({ id: pushDevice.id }),
    ),
});

const updateDelivered = SqlSchema.void({
  Request: Schema.Struct({ ...TokenKeySchema.fields, now: Schema.Date }),
  execute: ({ token, environment, now }) =>
    Database.use((db) =>
      db
        .update(pushDevice)
        .set({ lastDeliveredAt: now, failingSince: null, failureReason: null })
        .where(atToken({ token, environment })),
    ),
});

const updateFailed = SqlSchema.void({
  Request: Schema.Struct({ ...TokenKeySchema.fields, now: Schema.Date, reason: Schema.String }),
  execute: ({ token, environment, now, reason }) =>
    Database.use((db) =>
      db
        .update(pushDevice)
        .set({
          failingSince: sql`coalesce(${pushDevice.failingSince}, ${now})`,
          failureReason: reason,
        })
        .where(atToken({ token, environment })),
    ),
});

export function registerPushDevice(
  db: MemberDatabase,
  registration: PushDeviceRegistration,
): PushDeviceEffect<void> {
  const { userId } = db;

  return Effect.gen(function* () {
    const { token, environment } = registration;
    const moved = yield* findMovedPhone({ userId, token, environment });
    const apiVersion = registration.apiVersion ?? null;
    yield* upsertDevice({ userId, ...registration, apiVersion, now: yield* DateTime.nowAsDate });
    yield* forgetPhones(moved);
  });
}

function forgotten(deleted: PushDeviceEffect<readonly OwnedPhone[]>): PushDeviceEffect<boolean> {
  return Effect.gen(function* () {
    const phones = yield* deleted;
    yield* forgetPhones(phones);

    return phones.length > 0;
  });
}

export function unregisterPushDevice(
  db: MemberDatabase,
  key: PushDeviceToken,
): PushDeviceEffect<boolean> {
  return forgotten(deleteOwnDevice({ userId: db.userId, ...key }));
}

export function listPushDevices(userId: string): PushDeviceEffect<readonly PushDevice[]> {
  return findDevices(userId);
}

export function deletePushDeviceToken(key: PushDeviceToken): PushDeviceEffect<boolean> {
  return forgotten(deleteDeviceByToken(key));
}

export function readPushDeviceStatus(
  db: MemberDatabase,
  key: PushDeviceToken,
): PushDeviceEffect<Option.Option<PushDeviceStatusAnswer>> {
  return Effect.map(
    findOwnStanding({ userId: db.userId, ...key }),
    Option.map((row) => ({
      notify: row.notify,
      lastDeliveredAt: row.lastDeliveredAt?.getTime() ?? null,
      failingSince: row.failingSince?.getTime() ?? null,
      failureReason: row.failureReason,
    })),
  );
}

export function setPushDeviceNotify(
  db: MemberDatabase,
  key: PushDeviceToken,
  notify: PushNotify,
): PushDeviceEffect<boolean> {
  return Effect.map(
    updateOwnNotify({ userId: db.userId, ...key, notify }),
    (rows) => rows.length > 0,
  );
}

export function recordPushDelivered(key: PushDeviceToken): PushDeviceEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => updateDelivered({ ...key, now }));
}

export function recordPushFailed(key: PushDeviceToken, reason: string): PushDeviceEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    updateFailed({ ...key, now, reason: reason.slice(0, PUSH_FAILURE_REASON_MAX_CHARS) }),
  );
}
