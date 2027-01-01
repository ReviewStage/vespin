import { Duration, Effect } from "effect";
import { Redis, type RedisFailure } from "../core/redis.js";

const BEAT_KEPT_MS = Duration.toMillis(Duration.days(1));

interface DeviceKey {
  readonly userId: string;
  readonly id: string;
}

interface SeenDevice extends DeviceKey {
  readonly lastSeenAt: Date;
}

const beatKey = ({ userId, id }: DeviceKey) => `device:seen:${userId}:${id}`;

export function recordDeviceBeat(
  device: DeviceKey,
  at: Date,
): Effect.Effect<void, RedisFailure, Redis> {
  return Effect.flatMap(Redis, ({ use }) =>
    Effect.asVoid(use((client) => client.set(beatKey(device), at.getTime(), { px: BEAT_KEPT_MS }))),
  );
}

export function withLatestBeat<D extends SeenDevice>(
  devices: readonly D[],
): Effect.Effect<readonly D[], RedisFailure, Redis> {
  if (devices.length === 0) return Effect.succeed([]);

  return Effect.gen(function* () {
    const { use } = yield* Redis;
    const beats = yield* use((client) => client.mget<(number | null)[]>(devices.map(beatKey)));

    return devices.map((device, index) => {
      const beat = beats[index] ?? 0;

      return beat > device.lastSeenAt.getTime()
        ? { ...device, lastSeenAt: new Date(beat) }
        : device;
    });
  });
}

export function seenSince<D extends SeenDevice>(
  devices: readonly D[],
  since: Date,
): Effect.Effect<readonly D[], RedisFailure, Redis> {
  return Effect.map(withLatestBeat(devices), (seen) =>
    seen.filter((device) => device.lastSeenAt >= since),
  );
}
