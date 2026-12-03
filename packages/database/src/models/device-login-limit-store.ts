/**
 * device-login-limit-store.ts -- the usage limit a member's machine's own login to a harness is at: written as a turn on it ends at the limit, read by each launch on that machine.
 *
 * Every function is keyed by the account, so no account writes or reads the
 * limit of another's machine: a write names a machine of the account's own
 * or writes nothing, and a read of another's reads none
 * (`../schemas/device-login-limit.ts`).
 */

import { and, eq, gt, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { device } from "../schemas/device.js";
import { deviceLoginLimit } from "../schemas/device-login-limit.js";
import { CONVERSATION_RUNTIME, type ConversationRuntime } from "../storage-vocabulary.js";

type LimitEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const MachineRuntimeSchema = Schema.Struct({
  userId: Schema.String,
  deviceId: Schema.String,
  runtime: Schema.Literals(Object.values(CONVERSATION_RUNTIME)),
});

const upsertLimit = SqlSchema.void({
  Request: Schema.Struct({
    ...MachineRuntimeSchema.fields,
    resetsAt: Schema.Date,
    named: Schema.Boolean,
  }),
  execute: ({ userId, deviceId, runtime, resetsAt, named }) =>
    Database.use((db) =>
      db
        .insert(deviceLoginLimit)
        // Note that the row is written only beside a machine of the account's own, so no account marks another's.
        .select(
          db
            .select({
              userId: device.userId,
              deviceId: device.id,
              runtime: sql<ConversationRuntime>`${runtime}`.as("runtime"),
              resetsAt: sql<Date>`${resetsAt.toISOString()}::timestamptz`.as("resets_at"),
            })
            .from(device)
            .where(and(eq(device.id, deviceId), eq(device.userId, userId))),
        )
        .onConflictDoUpdate({
          target: [deviceLoginLimit.deviceId, deviceLoginLimit.runtime],
          // Note that a reset the harness named replaces the one standing, and a guessed one never brings it nearer.
          set: {
            resetsAt: named
              ? resetsAt
              : sql`greatest(${deviceLoginLimit.resetsAt}, ${resetsAt.toISOString()}::timestamptz)`,
          },
        }),
    ),
});

const findLimit = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...MachineRuntimeSchema.fields, now: Schema.Date }),
  Result: Schema.Struct({ resetsAt: Schema.Date }),
  execute: ({ userId, deviceId, runtime, now }) =>
    Database.use((db) =>
      db
        .select({ resetsAt: deviceLoginLimit.resetsAt })
        .from(deviceLoginLimit)
        .where(
          and(
            eq(deviceLoginLimit.userId, userId),
            eq(deviceLoginLimit.deviceId, deviceId),
            eq(deviceLoginLimit.runtime, runtime),
            gt(deviceLoginLimit.resetsAt, now),
          ),
        )
        .limit(1),
    ),
});

/**
 * Records that the account's machine's own login to the runtime's harness
 * is at its limit until `resetsAt`. A reset its harness `named` replaces
 * what was recorded before, since the latest word on a login is the one
 * that stands; a guessed one, where the harness named none, only lengthens
 * it, so it never cuts short a reset a harness named. A machine the account
 * does not hold is marked with nothing.
 */
export function recordDeviceLoginLimit(
  userId: string,
  deviceId: string,
  runtime: ConversationRuntime,
  reset: { readonly resetsAt: Date; readonly named: boolean },
): LimitEffect<void> {
  return upsertLimit({ userId, deviceId, runtime, ...reset });
}

/** When the account's machine's own login to the runtime's harness comes off its limit, where that is after `now`; none where it is at no limit. */
export function deviceLoginLimitedUntil(
  userId: string,
  deviceId: string,
  runtime: ConversationRuntime,
  now: Date,
): LimitEffect<Date | undefined> {
  return Effect.map(findLimit({ userId, deviceId, runtime, now }), (found) =>
    Option.getOrUndefined(Option.map(found, (row) => row.resetsAt)),
  );
}
