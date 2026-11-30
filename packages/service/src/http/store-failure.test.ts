/**
 * store-failure.test.ts -- a failure among others is written down only where it is the store's.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors";
import { Effect, Logger } from "effect";
import { ConnectionError, SqlError } from "effect/sql/SqlError";
import { HOSTED_REFUSAL } from "./http-effect.js";
import { logStoreFailureAmong } from "./store-failure.js";

/** Every line logged while the effect runs. */
function logging(logged: string[]) {
  return Effect.provide(
    Logger.layer([
      Logger.make((options) => {
        logged.push([options.message].flat().map(String).join(" "));
      }),
    ]),
  );
}

const CLOSED = new SqlError({
  reason: new ConnectionError({
    cause: new Error("closed"),
    message: "closed",
    operation: "query",
  }),
});

it.effect("writes down a statement's failure, raw or Drizzle's, and passes over a refusal", () =>
  Effect.gen(function* () {
    const logged: string[] = [];

    yield* Effect.forEach(
      [
        CLOSED,
        new EffectDrizzleQueryError({ query: "select 1", params: [], cause: CLOSED }),
        HOSTED_REFUSAL.UNAVAILABLE,
      ],
      logStoreFailureAmong,
    ).pipe(logging(logged));

    assert.equal(logged.length, 2);
    assert.ok(logged.every((line) => line.startsWith("Hosted store unavailable: ")));
  }),
);
