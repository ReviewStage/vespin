import { Lock, type LockAcquireConfig, type LockCreateConfig } from "@upstash/lock";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis as UpstashRedis } from "@upstash/redis";
import { Config, Context, Data, Effect, Layer, Redacted } from "effect";

export const REDIS_ENVIRONMENT = {
  URL: "UPSTASH_REDIS_REST_URL",
  TOKEN: "UPSTASH_REDIS_REST_TOKEN",
  KV_URL: "KV_REST_API_URL",
  KV_TOKEN: "KV_REST_API_TOKEN",
} as const;

const REDIS_CALL_DEADLINE_MS = 5_000;

const REDIS_ERROR_CODE = /(?:^|failed: )([A-Z]{2,})\b/;

export class RedisFailure extends Data.TaggedError("RedisFailure")<{
  readonly reason: string;
  readonly code?: string;
}> {
  override get message(): string {
    return `Redis call failed: ${this.reason}${this.code === undefined ? "" : ` ${this.code}`}`;
  }
}

function redisFailureOf(cause: unknown): RedisFailure {
  if (!(cause instanceof Error)) return new RedisFailure({ reason: "Unknown" });
  const code = REDIS_ERROR_CODE.exec(cause.message)?.[1];

  return new RedisFailure({ reason: cause.name, ...(code !== undefined && { code }) });
}

type RateLimiterOptions = Omit<ConstructorParameters<typeof Ratelimit>[0], "redis" | "timeout">;

type LockOptions = Omit<LockCreateConfig, "redis">;

export function redisOver(client: UpstashRedis) {
  const use = <A>(call: (client: UpstashRedis) => Promise<A>): Effect.Effect<A, RedisFailure> =>
    Effect.tryPromise({ try: () => call(client), catch: redisFailureOf });

  return {
    use,
    rateLimiter: (options: RateLimiterOptions) => {
      const limiter = new Ratelimit({ ...options, redis: client, timeout: 0 });

      return {
        limit: (...request: Parameters<Ratelimit["limit"]>) => use(() => limiter.limit(...request)),
        remaining: (identifier: string) => use(() => limiter.getRemaining(identifier)),
        reset: (identifier: string) => use(() => limiter.resetUsedTokens(identifier)),
      };
    },
    lock: (options: LockOptions) => {
      const lock = new Lock({ ...options, redis: client });

      return {
        acquire: (acquiring?: LockAcquireConfig) => use(() => lock.acquire(acquiring)),
        extend: (milliseconds: number) => use(() => lock.extend(milliseconds)),
        release: use(() => lock.release()),
      };
    },
  };
}

export class Redis extends Context.Service<Redis, ReturnType<typeof redisOver>>()("Redis") {}

const credentialsNamed = (url: string, token: string) =>
  Config.all({
    url: Config.NonEmptyString(url),
    token: Config.map(Config.NonEmptyString(token), Redacted.make),
  });

const redisCredentials = credentialsNamed(REDIS_ENVIRONMENT.URL, REDIS_ENVIRONMENT.TOKEN).pipe(
  Config.orElse(() => credentialsNamed(REDIS_ENVIRONMENT.KV_URL, REDIS_ENVIRONMENT.KV_TOKEN)),
);

export const redisFromEnvironment: Layer.Layer<Redis, Config.ConfigError | RedisFailure> =
  Layer.effect(
    Redis,
    Effect.flatMap(redisCredentials, ({ url, token }) =>
      Effect.try({
        try: () =>
          redisOver(
            new UpstashRedis({
              url,
              token: Redacted.value(token),
              enableAutoPipelining: false,
              signal: () => AbortSignal.timeout(REDIS_CALL_DEADLINE_MS),
            }),
          ),
        catch: redisFailureOf,
      }),
    ),
  );
