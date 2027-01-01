import { Redis, type RedisFailure } from "@repo/database/core/redis";
import { Ratelimit } from "@upstash/ratelimit";
import type { BetterAuthRateLimitStorage } from "better-auth";
import { Effect } from "effect";

const KEY_PREFIX = "auth-rate-limit";

type RunRedis = <A>(effect: Effect.Effect<A, RedisFailure, Redis>) => Promise<A>;

export function redisRateLimitStorage(run: RunRedis): BetterAuthRateLimitStorage {
  return {
    consume: (key, { window, max }) =>
      run(
        Effect.gen(function* () {
          const redis = yield* Redis;

          const limiter = redis.rateLimiter({
            prefix: KEY_PREFIX,
            limiter: Ratelimit.slidingWindow(max, `${window} s`),
            ephemeralCache: false,
          });

          const { success, reset } = yield* limiter.limit(key);

          return {
            allowed: success,
            retryAfter: success ? null : Math.ceil((reset - Date.now()) / 1000),
          };
        }),
      ),
  };
}
