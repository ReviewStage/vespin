import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { TRIGGER_VERIFICATION } from "../trigger-source.js";
import { SentryApp, sentryAppService } from "./sentry-app-config.js";
import { sentryTriggerSource } from "./sentry-trigger-source.js";

/**
 * The Sentry integration's deliveries as its trigger source reads them: a
 * delivery signed under the client secret over its own bytes is the
 * integration's, and a tampered body, another secret, or no signature is
 * not. Synthetic secrets throughout.
 */

const SECRET = "synthetic-client-secret";

function fixture(name: string): string {
  return readFileSync(new URL(`./__fixtures__/${name}.json`, import.meta.url), "utf8");
}

function signed(body: string, secret = SECRET): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

const configured = Layer.succeed(
  SentryApp,
  sentryAppService({ slug: "luke", clientId: "client", clientSecret: Redacted.make(SECRET) }, []),
);

const verify = (headers: Record<string, string>, body: string) =>
  sentryTriggerSource
    .verify({ headers }, new TextEncoder().encode(body))
    .pipe(Effect.provide(configured));

it.effect("a delivery signed under the client secret over its own bytes is the integration's", () =>
  Effect.gen(function* () {
    const body = fixture("issue-created");
    assert.equal(
      yield* verify({ "sentry-hook-signature": signed(body) }, body),
      TRIGGER_VERIFICATION.VALID,
    );
  }),
);

it.effect(
  "a tampered body, another secret, no signature, or a signature that is no hex is refused",
  () =>
    Effect.gen(function* () {
      const body = fixture("issue-created");
      const tampered = body.replace("connection pool exhausted", "all is well");
      assert.equal(
        yield* verify({ "sentry-hook-signature": signed(body) }, tampered),
        TRIGGER_VERIFICATION.INVALID,
      );
      assert.equal(
        yield* verify({ "sentry-hook-signature": signed(body, "another-secret") }, body),
        TRIGGER_VERIFICATION.INVALID,
      );
      assert.equal(yield* verify({}, body), TRIGGER_VERIFICATION.INVALID);
      assert.equal(
        yield* verify({ "sentry-hook-signature": `zz${signed(body).slice(2)}` }, body),
        TRIGGER_VERIFICATION.INVALID,
      );
    }),
);

it.effect("a deployment holding no client secret trusts nothing", () =>
  Effect.gen(function* () {
    const body = fixture("issue-created");

    const verdict = yield* sentryTriggerSource
      .verify(
        { headers: { "sentry-hook-signature": signed(body) } },
        new TextEncoder().encode(body),
      )
      .pipe(Effect.provide(Layer.succeed(SentryApp, sentryAppService(undefined, ["SECRET"]))));

    assert.equal(verdict, TRIGGER_VERIFICATION.UNCONFIGURED);
  }),
);
