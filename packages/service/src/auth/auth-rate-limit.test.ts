import { afterEach, expect, layer } from "@effect/vitest";
import { type Redis, RedisFailure } from "@repo/database/core/redis";
import { testRedis } from "@repo/database/testing/redis";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { Effect } from "effect";
import { vi } from "vitest";
import { redisRateLimitStorage } from "./auth-rate-limit.js";

const ORIGIN = "https://app.test";

const SIGN_IN_LIMIT = { MAX: 3, WINDOW_SECONDS: 10 } as const;

const WINDOW_START = new Date("2026-12-31T12:00:00.000Z");

const HTTP = { UNAUTHORIZED: 401, TOO_MANY_REQUESTS: 429 } as const;

function limitedAuth(run: Parameters<typeof redisRateLimitStorage>[0]) {
  return betterAuth({
    baseURL: ORIGIN,
    secret: "auth-rate-limit-test-secret-with-enough-length",
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: true, customStorage: redisRateLimitStorage(run) },
    advanced: { ipAddress: { ipAddressHeaders: ["x-real-ip"] } },
  });
}

function signIn(auth: ReturnType<typeof limitedAuth>, address: string): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-real-ip": address },
      body: JSON.stringify({ email: "nobody@app.test", password: "a-password-long-enough" }),
    }),
  );
}

afterEach(() => {
  vi.useRealTimers();
});

layer(testRedis)("sign-in requests counted in Redis", (it) => {
  it.effect("refuses an address past its limit until the window passes, and no other address", () =>
    Effect.gen(function* () {
      vi.useFakeTimers({ toFake: ["Date"], now: WINDOW_START });
      const services = yield* Effect.context<Redis>();
      const auth = limitedAuth(Effect.runPromiseWith(services));
      const from = (address: string) => Effect.promise(() => signIn(auth, address));

      const answers = yield* Effect.replicateEffect(from("203.0.113.1"), SIGN_IN_LIMIT.MAX + 1);

      expect(answers.map(({ status }) => status)).toEqual([
        HTTP.UNAUTHORIZED,
        HTTP.UNAUTHORIZED,
        HTTP.UNAUTHORIZED,
        HTTP.TOO_MANY_REQUESTS,
      ]);
      expect(answers.at(-1)?.headers.get("x-retry-after")).toBe(
        String(SIGN_IN_LIMIT.WINDOW_SECONDS),
      );
      expect((yield* from("203.0.113.2")).status).toBe(HTTP.UNAUTHORIZED);

      vi.setSystemTime(WINDOW_START.getTime() + 2 * SIGN_IN_LIMIT.WINDOW_SECONDS * 1000);
      expect((yield* from("203.0.113.1")).status).toBe(HTTP.UNAUTHORIZED);
    }),
  );

  it.effect("lets no request through uncounted when Redis fails", () =>
    Effect.gen(function* () {
      const auth = limitedAuth(() => Promise.reject(new RedisFailure({ reason: "TimeoutError" })));
      const answered = yield* Effect.exit(Effect.tryPromise(() => signIn(auth, "203.0.113.3")));

      expect(answered._tag).toBe("Failure");
    }),
  );
});
