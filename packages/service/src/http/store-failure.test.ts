import { expect, it } from "@effect/vitest";
import { RedisFailure } from "@repo/database/core/redis";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors";
import { Cause, Effect } from "effect";
import {
  ConnectionError,
  DeadlockError,
  SqlError,
  type SqlErrorReason,
  SqlSyntaxError,
} from "effect/sql/SqlError";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "./http-effect.js";

const SECRET = "fixture-member-words";

const driverError = (code: string) => Object.assign(new Error(`refused ${SECRET}`), { code });

const queryError = (reason: SqlErrorReason) =>
  new EffectDrizzleQueryError({
    query: `select '${SECRET}'`,
    params: [SECRET],
    cause: Cause.fail(new SqlError({ reason })),
  });

it.effect("a database failure is counted and reported by kind and code, never by its values", () =>
  Effect.gen(function* () {
    const seen = yield* sentTelemetry(
      Effect.gen(function* () {
        const refusals = yield* Effect.forEach(
          [
            new SqlError({ reason: new ConnectionError({ cause: driverError("ECONNREFUSED") }) }),
            queryError(new SqlSyntaxError({ cause: driverError("42703") })),
            queryError(new DeadlockError({ cause: driverError("40P01") })),
            new RedisFailure({ reason: "TimeoutError" }),
          ],
          (failure) => Effect.flip(hostedStoreOrUnavailable(Effect.fail(failure))),
        );

        expect(new Set(refusals)).toEqual(new Set([HOSTED_REFUSAL.UNAVAILABLE]));
      }),
    );

    expect(seen.warnings).toHaveLength(4);
    expect(seen.metrics("app.db.errors")).toEqual([
      { value: 1, attributes: { kind: "SqlError: ConnectionError", code: "ECONNREFUSED" } },
      { value: 1, attributes: { kind: "SqlError: SqlSyntaxError", code: "42703" } },
      { value: 1, attributes: { kind: "SqlError: DeadlockError", code: "40P01" } },
    ]);
    // Sentry processes each event asynchronously, so they can arrive in either order.
    expect(seen.events).toHaveLength(2);
    expect(seen.events.map(({ extra }) => extra)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ cause: "SqlError: ConnectionError", code: "ECONNREFUSED" }),
        expect.objectContaining({ cause: "SqlError: SqlSyntaxError", code: "42703" }),
      ]),
    );
    expect(seen.text).not.toContain(SECRET);
  }),
);
