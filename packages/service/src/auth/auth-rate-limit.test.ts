import { afterEach, beforeEach, expect, layer } from "@effect/vitest";
import { type Redis, RedisFailure } from "@repo/database/core/redis";
import { testRedis } from "@repo/database/testing/redis";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { Cause, type Context, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { vi } from "vitest";
import type { DeletionServices } from "../accounts/deletion-hooks.js";
import type { ChiefOfStaffServices } from "../agents/chief-of-staff.js";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { authApp } from "./auth-app.js";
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

const noWorkspaces = {
  createOrganization: () => Effect.fail(new Cause.UnknownError("no workspace is made here")),
};

const EMAIL = "nobody@app.test";

const PASSWORD = "a-password-long-enough";

function signInRequest(address: string): Request {
  return new Request(`${ORIGIN}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "x-real-ip": address },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
}

function signIn(auth: ReturnType<typeof limitedAuth>, address: string): Promise<Response> {
  return auth.handler(signInRequest(address));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: WINDOW_START });
});

afterEach(() => {
  vi.useRealTimers();
});

layer(testRedis)("sign-in requests counted in Redis", (it) => {
  it.effect("refuses an address past its limit until the window passes, and no other address", () =>
    Effect.gen(function* () {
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

  it.effect("counts refused and rate-limited sign-ins, and sends nothing they carried", () =>
    Effect.gen(function* () {
      const redis = yield* Effect.context<Redis>();
      const auth = limitedAuth(Effect.runPromiseWith(redis));

      const seen = yield* sentTelemetry(
        Effect.gen(function* () {
          // SAFETY: a refused sign-in makes no account, so no step that reads the other services runs.
          const services = (yield* Effect.context<never>()) as Context.Context<
            ChiefOfStaffServices | DeletionServices
          >;

          const { handler, dispose } = HttpRouter.toWebHandler(
            authApp((request) => auth.handler(request), noWorkspaces).pipe(
              HttpRouter.provideRequest(Layer.succeedContext(services)),
            ),
            { disableLogger: true },
          );

          yield* Effect.replicateEffect(
            Effect.promise(() => handler(signInRequest("203.0.113.4"), services)),
            SIGN_IN_LIMIT.MAX + 1,
          );
          yield* Effect.promise(() => dispose());
        }),
      );

      const refused = Array.from({ length: SIGN_IN_LIMIT.MAX }, () => "refused");

      expect(seen.metrics("app.auth.failures")).toEqual(
        refused.map((reason) => ({ value: 1, attributes: { reason } })),
      );
      expect(seen.metrics("app.rate_limit.rejected")).toEqual([
        { value: 1, attributes: { scope: "auth" } },
      ]);
      expect(seen.warnings).toEqual([
        ...refused.map((reason) => ({ message: "authentication failed", reason })),
        { message: "rate limit rejected", scope: "auth" },
      ]);

      for (const held of ["203.0.113.4", EMAIL, PASSWORD]) expect(seen.text).not.toContain(held);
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
