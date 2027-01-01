import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { Effect, Redacted } from "effect";
import { HttpServerRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { HOSTED_REFUSAL, hostedJsonResponse } from "../http/http-effect.js";
import { sentWebhookMetrics } from "../testing/sent-metrics.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { webhookIngress } from "./webhook-ingress.js";
import { WEBHOOK_PROVIDER } from "./webhook-metrics.js";

const SECRET = "signing-secret-fixture";
const BODY_WORDS = "private-body-fixture";
const DELIVERY_ID = "private-delivery-fixture";
const RETRY_HEADER = "x-fixture-retry";
const BODY = JSON.stringify({ words: BODY_WORDS });

const handled = Effect.as(TestClock.adjust("25 millis"), hostedJsonResponse(200, {}));

const DELIVERIES = [
  { outcome: "ok", handle: handled, millis: 25 },
  { outcome: "duplicate", handle: handled, headers: { [RETRY_HEADER]: "1" }, millis: 25 },
  { outcome: "invalid_signature", handle: handled, secret: "another-secret", millis: 0 },
  { outcome: "bad_request", handle: handled, body: `{${BODY_WORDS}`, millis: 0 },
  { outcome: "error", handle: Effect.fail(HOSTED_REFUSAL.UNAVAILABLE), millis: 0 },
  { outcome: "error", handle: Effect.die(new Error("a defect")), millis: 0 },
  {
    outcome: "error",
    handle: Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
    headers: { [RETRY_HEADER]: "1" },
    millis: 0,
  },
];

it.effect.each(DELIVERIES)(
  "a webhook delivery is counted once as $outcome with its duration, and nothing it carried is sent",
  ({ outcome, handle, headers, secret = SECRET, body = BODY, millis }) =>
    Effect.gen(function* () {
      const sentry = recordingSentry();

      const request = new Request("https://app.test/api/fixture", {
        method: "POST",
        headers: {
          "x-fixture-delivery": DELIVERY_ID,
          "x-fixture-signature": createHmac("sha256", secret).update(body).digest("hex"),
          ...headers,
        },
        body,
      });

      yield* webhookIngress({
        signature: {
          source: WEBHOOK_PROVIDER.SENTRY,
          header: "x-fixture-signature",
          encoding: "hex",
        },
        maximumBytes: 1024,
        retryHeader: RETRY_HEADER,
        credential: () => Effect.succeed({ secret: Redacted.make(SECRET) }),
        deliveryId: (delivered) => delivered.headers["x-fixture-delivery"],
        handle: () => handle,
      }).pipe(
        Effect.withSpan("web/fixtureEndpoint"),
        Effect.exit,
        Effect.provideService(
          HttpServerRequest.HttpServerRequest,
          HttpServerRequest.fromWeb(request),
        ),
        Effect.provide([noDatabase, sentry.layer]),
      );

      assert.deepEqual(sentWebhookMetrics(sentry), [
        {
          name: "app.webhook.received",
          value: 1,
          attributes: { provider: "sentry", outcome },
        },
        {
          name: "app.webhook.duration_ms",
          value: millis,
          unit: "millisecond",
          attributes: { provider: "sentry" },
        },
      ]);
      const sent = JSON.stringify(sentry.sent);
      assert.ok(sent.includes("web/fixtureEndpoint"), "the endpoint's span is sent");

      for (const held of [SECRET, BODY_WORDS, DELIVERY_ID, "x-fixture-signature"]) {
        assert.ok(!sent.includes(held), `${held} is not sent`);
      }
    }),
);
