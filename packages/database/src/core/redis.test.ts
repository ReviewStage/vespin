import { expect, it, layer } from "@effect/vitest";
import { Ratelimit } from "@upstash/ratelimit";
import { ConfigProvider, Context, Effect, Layer } from "effect";
import { ValkeyServer } from "valkey-wasm";
import { vi } from "vitest";
import { testRedis } from "../testing/redis.js";
import { REDIS_ENVIRONMENT, Redis, redisFromEnvironment } from "./redis.js";

const TOKEN = "fixture-redis-token";

const redisReading = (env: Record<string, string>) =>
  redisFromEnvironment.pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))));

const firstUse = (env: Record<string, string>) =>
  Effect.flatMap(Redis, ({ use }) => use((client) => client.set("key", "private value"))).pipe(
    Effect.provide(redisReading(env)),
  );

layer(testRedis)("over an in-memory server", (it) => {
  it.effect("keeps a value until its time to live runs out", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      yield* use((client) => client.set("presence", { at: 1 }, { px: 60_000 }));
      expect(yield* use((client) => client.get("presence"))).toEqual({ at: 1 });
      expect(yield* use((client) => client.pttl("presence"))).toBeGreaterThan(50_000);
      yield* use((client) => client.pexpireat("presence", 1));
      expect(yield* use((client) => client.get("presence"))).toBeNull();
    }),
  );

  it.effect("runs pipelines and transactions", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;

      expect(
        yield* use((client) => client.pipeline().hset("held", { by: "a" }).hgetall("held").exec()),
      ).toEqual([1, { by: "a" }]);

      expect(yield* use((client) => client.multi().incr("count").incr("count").exec())).toEqual([
        1, 2,
      ]);
    }),
  );

  it.effect("lets one holder at a time through a lock", () =>
    Effect.gen(function* () {
      const redis = yield* Redis;
      const options = { id: "lock", lease: 60_000, retry: { attempts: 1, delay: 0 } };
      const holder = redis.lock(options);
      const waiter = redis.lock(options);

      expect(yield* holder.acquire()).toBe(true);
      expect(yield* waiter.acquire()).toBe(false);
      expect(yield* waiter.release).toBe(false);
      expect(yield* holder.extend(60_000)).toBe(true);
      expect(yield* holder.release).toBe(true);
      expect(yield* waiter.acquire()).toBe(true);
    }),
  );

  it.effect("refuses past a rate limit until it is reset", () =>
    Effect.gen(function* () {
      const redis = yield* Redis;

      const limiter = redis.rateLimiter({
        prefix: "sign-in",
        limiter: Ratelimit.slidingWindow(2, "1 h"),
        ephemeralCache: false,
      });

      const allowed = Effect.map(limiter.limit("member"), ({ success }) => success);

      expect([yield* allowed, yield* allowed, yield* allowed]).toEqual([true, true, false]);
      expect((yield* limiter.limit("another")).success).toBe(true);
      yield* limiter.reset("member");
      expect(yield* allowed).toBe(true);
    }),
  );

  it.effect("names what Redis refused without the command it was sent", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      yield* use((client) => client.set("text", "private value"));
      const failure = yield* Effect.flip(use((client) => client.lpush("text", "private value")));

      expect(failure).toMatchObject({ reason: "UpstashError", code: "WRONGTYPE" });
      expect(`${failure.stack}${JSON.stringify(failure)}`).not.toContain("private value");
    }),
  );
});

it.live("keeps servers open at once apart, and refuses a port already taken", () =>
  Effect.gen(function* () {
    const open = Effect.map(Layer.build(testRedis), Context.get(Redis));

    const servers = yield* Effect.all(
      Array.from({ length: 4 }, () => open),
      {
        concurrency: "unbounded",
      },
    );

    yield* Effect.forEach(servers, ({ use }, index) => use((client) => client.set("own", index)));

    expect(yield* Effect.forEach(servers, ({ use }) => use((client) => client.get("own")))).toEqual(
      [0, 1, 2, 3],
    );

    const taken = yield* Effect.acquireRelease(
      Effect.promise(() => new ValkeyServer({ port: 0 }).start()),
      (server) => Effect.promise(() => server.stop()),
    );

    yield* Effect.promise(() =>
      expect(new ValkeyServer({ port: taken.port }).start()).rejects.toThrow("EADDRINUSE"),
    );
  }).pipe(Effect.scoped),
);

it.effect.each([
  { url: REDIS_ENVIRONMENT.URL, token: REDIS_ENVIRONMENT.TOKEN },
  { url: REDIS_ENVIRONMENT.KV_URL, token: REDIS_ENVIRONMENT.KV_TOKEN },
])("reads its credentials from $url and $token", ({ url, token }) =>
  Effect.gen(function* () {
    const sent = vi.fn(async (..._call: Parameters<typeof fetch>) =>
      Response.json({ result: "OK" }),
    );

    vi.stubGlobal("fetch", sent);

    expect(yield* firstUse({ [url]: "https://redis.test", [token]: TOKEN })).toBe("OK");
    expect(sent.mock.calls[0]?.[0]).toBe("https://redis.test");
    expect(sent.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
  }).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals()))),
);

it.effect("fails without the token or address when a setting is missing or wrong", () =>
  Effect.gen(function* () {
    const missing = yield* Effect.flip(firstUse({ [REDIS_ENVIRONMENT.TOKEN]: TOKEN }));

    const wrong = yield* Effect.flip(
      firstUse({
        [REDIS_ENVIRONMENT.URL]: `rediss://default:${TOKEN}@redis.test:6379`,
        [REDIS_ENVIRONMENT.TOKEN]: TOKEN,
      }),
    );

    expect(missing._tag).toBe("ConfigError");
    expect(wrong).toHaveProperty("reason", "UrlError");
    expect(`${missing}${wrong}${JSON.stringify([missing, wrong])}`).not.toContain(TOKEN);
  }),
);
