import type { MachineUsage } from "@repo/features/machine-command-wire";
import { Effect, Schema } from "effect";
import type { StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import type { MemberDatabase } from "../core/scoped-db.js";

export const MACHINE_LISTENER_FRESH_MS = 45_000;

type ListenerEffect<A> = Effect.Effect<A, StoreFailure, Redis>;

const accountKey = (userId: string) => `machine-listener:account:${userId}`;

export const deviceListenerKey = (deviceId: string) => `machine-listener:device:${deviceId}`;

const HeardSchema = Schema.Struct({
  seenAt: Schema.Number,
  usage: Schema.optionalKey(Schema.Struct({ cpu: Schema.Number, memory: Schema.Number })),
});

export type MachineHeard = typeof HeardSchema.Type;

const decodeHeard = Schema.decodeUnknownEffect(Schema.Array(Schema.NullOr(HeardSchema)));

export function hearAccount(db: MemberDatabase): ListenerEffect<void> {
  return Redis.use(({ use }) =>
    Effect.asVoid(
      use((client) => client.set(accountKey(db.userId), 1, { px: MACHINE_LISTENER_FRESH_MS })),
    ),
  );
}

export function accountListening(db: MemberDatabase): ListenerEffect<boolean> {
  return Redis.use(({ use }) =>
    Effect.map(
      use((client) => client.exists(accountKey(db.userId))),
      (standing) => standing > 0,
    ),
  );
}

export function hearDevice(
  deviceId: string,
  now: Date,
  usage: MachineUsage | undefined,
): ListenerEffect<{ readonly wasListening: boolean }> {
  const heard: MachineHeard = {
    seenAt: now.getTime(),
    ...(usage === undefined ? undefined : { usage: { cpu: usage.cpu, memory: usage.memory } }),
  };

  return Redis.use(({ use }) =>
    Effect.map(
      use((client) =>
        client.set(deviceListenerKey(deviceId), heard, {
          px: MACHINE_LISTENER_FRESH_MS,
          get: true,
        }),
      ),
      (prior) => ({ wasListening: prior !== null }),
    ),
  );
}

export function devicesHeard(
  deviceIds: readonly string[],
): ListenerEffect<ReadonlyMap<string, MachineHeard>> {
  if (deviceIds.length === 0) return Effect.succeed(new Map());

  return Redis.use(({ use }) =>
    Effect.gen(function* () {
      const kept = yield* use((client) => client.mget(deviceIds.map(deviceListenerKey)));
      const heard = yield* decodeHeard(kept);

      return new Map(
        deviceIds.flatMap((id, at) => {
          const each = heard[at];

          return each === undefined || each === null ? [] : [[id, each] as const];
        }),
      );
    }),
  );
}
