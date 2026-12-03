import { HTTP_METHOD } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, Duration, Effect, Layer, Result, Schema } from "effect";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import { EXCESS_KEYS } from "../core.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { hmacVerifier } from "../triggers/trigger-source.js";
import { BillingEnvironment } from "./billing-environment.js";

export const METRONOME_WEBHOOK_PATH = "/api/billing/metronome-webhook";

const MAXIMUM_DELIVERY_BYTES = 1024 * 1024;

const DELIVERY_HEADER = {
  DATE: "x-metronome-date",
  LEGACY_DATE: "date",
  SIGNATURE: "metronome-webhook-signature",
} as const;

const DATE_TOLERANCE = Duration.minutes(5);

const METRONOME_EVENT = {
  BILLING_PROVIDER_ERROR: "invoice.billing_provider_error",
} as const;

const DeliverySchema = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  type: Schema.String,
  properties: Schema.optionalKey(Schema.Struct({ invoice_id: Schema.optionalKey(Schema.String) })),
});

const readDelivery = readEither(DeliverySchema, { excess: EXCESS_KEYS.DROP });

/**
 * Metronome's signature: the hex HMAC-SHA256 of its date header, a newline,
 * and the body, the date within the tolerance of now either way.
 */
const signatureHolds = hmacVerifier({
  header: DELIVERY_HEADER.SIGNATURE,
  encoding: "hex",
  timestamp: {
    read: (request) =>
      request.headers[DELIVERY_HEADER.DATE] ?? request.headers[DELIVERY_HEADER.LEGACY_DATE],
    instant: (spelled) => {
      const sentAt = Date.parse(spelled);

      return Number.isNaN(sentAt) ? undefined : sentAt;
    },
    signedAhead: (spelled) => `${spelled}\n`,
    tolerance: DATE_TOLERANCE,
  },
});

const deliveryEndpoint = /* @__PURE__ */ Effect.fn("web/metronomeWebhookEndpoint")(
  function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    HttpServerRequest.HttpServerRequest | BillingEnvironment
  > {
    const request = yield* HttpServerRequest.HttpServerRequest;

    if (request.method !== HTTP_METHOD.POST) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const { metronomeWebhookSecret } = yield* BillingEnvironment;

    if (metronomeWebhookSecret === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    }

    const body = yield* readBodyBytesEffect(MAXIMUM_DELIVERY_BYTES);

    const now = yield* Clock.currentTimeMillis;

    if (!signatureHolds(request, body, metronomeWebhookSecret, now)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    }

    const delivery = readDelivery(yield* parseJsonBytes(body));

    if (Result.isFailure(delivery)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    const event = delivery.success;

    if (event.type === METRONOME_EVENT.BILLING_PROVIDER_ERROR) {
      yield* Effect.logError(
        `Metronome could not hand an invoice to its billing provider: event ${event.id ?? "unnamed"}, invoice ${event.properties?.invoice_id ?? "unnamed"}`,
      );
    }

    return hostedJsonResponse(200, { received: true });
  },
);

export function metronomeWebhookApp(): WebRoutes<BillingEnvironment> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, METRONOME_WEBHOOK_PATH, hostedRefusing(deliveryEndpoint())),
    hostedNotFoundRoute,
  );
}
