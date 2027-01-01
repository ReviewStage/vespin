import { Effect } from "effect";
import { Redis, type RedisFailure } from "../core/redis.js";
import type { ConversationRuntime } from "../storage-vocabulary.js";

type LimitEffect<A> = Effect.Effect<A, RedisFailure, Redis>;

const keyOf = (userId: string, deviceId: string, runtime: ConversationRuntime) =>
  `device-login-limit:${userId}:${deviceId}:${runtime}`;

export function recordDeviceLoginLimit(
  userId: string,
  deviceId: string,
  runtime: ConversationRuntime,
  reset: { readonly resetsAt: Date; readonly named: boolean },
): LimitEffect<void> {
  const key = keyOf(userId, deviceId, runtime);
  const pxat = reset.resetsAt.getTime();

  return Effect.flatMap(Redis, ({ use }) =>
    Effect.asVoid(
      use((client) => client.set(key, pxat, reset.named ? { pxat } : { pxat, nx: true })),
    ),
  );
}

export function deviceLoginLimitedUntil(
  userId: string,
  deviceId: string,
  runtime: ConversationRuntime,
): LimitEffect<Date | undefined> {
  return Effect.flatMap(Redis, ({ use }) =>
    Effect.map(
      use((client) => client.get<number>(keyOf(userId, deviceId, runtime))),
      (resetsAt) => (resetsAt === null ? undefined : new Date(resetsAt)),
    ),
  );
}
