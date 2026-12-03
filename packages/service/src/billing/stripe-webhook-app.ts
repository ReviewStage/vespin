import type { DatabaseServices } from "@repo/database/core/query";
import {
  recordStripeCustomer,
  setStripeCustomerBlocked,
  workspaceBilling,
  workspaceBillingOfStripeCustomer,
} from "@repo/database/models/workspace-billing";
import { HTTP_METHOD, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, Duration, Effect, Layer, Option, type Redacted, Result, Schema } from "effect";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import type * as HttpClient from "effect/http/HttpClient";
import { EXCESS_KEYS } from "../core.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { hmacVerifier } from "../triggers/trigger-source.js";
import { BillingEnvironment, type BillingEnvironmentValues } from "./billing-environment.js";
import { linkMetronomeToStripe, MetronomeCallFailed } from "./metronome.js";
import {
  newestPaymentMethod,
  StripeCallFailed,
  setDefaultPaymentMethod,
  setupIntentPaymentMethod,
} from "./stripe.js";
import { workspaceContract } from "./workspace-contract.js";

export const STRIPE_WEBHOOK_PATH = "/api/billing/stripe-webhook";

const MAXIMUM_DELIVERY_BYTES = 1024 * 1024;

const SIGNATURE_HEADER = "stripe-signature";

const SIGNATURE_PART = {
  TIMESTAMP: "t",
  V1: "v1",
} as const;

const TIMESTAMP_TOLERANCE = Duration.minutes(5);

const STRIPE_EVENT = {
  CHECKOUT_COMPLETED: "checkout.session.completed",
  CUSTOMER_UPDATED: "customer.updated",
  INVOICE_UNCOLLECTIBLE: "invoice.marked_uncollectible",
  INVOICE_PAID: "invoice.paid",
} as const;

const SETUP_MODE = "setup";

const MILLIS_PER_SECOND = 1000;

const EventSchema = Schema.Struct({
  type: Schema.String,
  data: Schema.Struct({ object: Schema.Unknown }),
});

const readEvent = readEither(EventSchema, { excess: EXCESS_KEYS.DROP });

const CheckoutSchema = Schema.Struct({
  mode: Schema.String,
  customer: Schema.NullOr(Schema.String),
  setup_intent: Schema.NullOr(Schema.String),
  client_reference_id: Schema.NullOr(Schema.String),
});

const readCheckout = readEither(CheckoutSchema, { excess: EXCESS_KEYS.DROP });

const CustomerSchema = Schema.Struct({
  id: Schema.String,
  invoice_settings: Schema.Struct({ default_payment_method: Schema.NullOr(Schema.String) }),
});

const readCustomer = readEither(CustomerSchema, { excess: EXCESS_KEYS.DROP });

const InvoiceSchema = Schema.Struct({ customer: Schema.NullOr(Schema.String) });

const readInvoice = readEither(InvoiceSchema, { excess: EXCESS_KEYS.DROP });

/**
 * The header's parts, each a key and its whole value: a part split at its
 * first `=` alone, so anything trailing a value is read as the value's and
 * refused with it, never cut away.
 */
function signatureParts(header: string): readonly (readonly [string, string | undefined])[] {
  return header.split(",").map((part) => {
    const equals = part.indexOf("=");

    return equals === -1 ? [part, undefined] : [part.slice(0, equals), part.slice(equals + 1)];
  });
}

/**
 * Stripe's signature: `t=` the seconds it was signed at, and one `v1=` hex
 * HMAC-SHA256 or more over that timestamp and the body, any one of which
 * holds, within the tolerance of now either way.
 */
const signatureHolds = hmacVerifier({
  header: SIGNATURE_HEADER,
  encoding: "hex",
  digests: (header) =>
    signatureParts(header).flatMap(([key, value]) =>
      key === SIGNATURE_PART.V1 && value !== undefined ? [value] : [],
    ),
  timestamp: {
    read: (request) =>
      signatureParts(request.headers[SIGNATURE_HEADER] ?? "").find(
        ([key]) => key === SIGNATURE_PART.TIMESTAMP,
      )?.[1],
    instant: (spelled) =>
      /^\d+$/u.test(spelled) ? Number(spelled) * MILLIS_PER_SECOND : undefined,
    signedAhead: (spelled) => `${spelled}.`,
    tolerance: TIMESTAMP_TOLERANCE,
  },
});

function stepFailed(failure: StripeCallFailed | MetronomeCallFailed) {
  return Effect.logError(
    `a Stripe event's billing step failed, to be delivered again: ${failure.path} answered ${failure.status ?? "nothing"}: ${failure.message}`,
  ).pipe(Effect.andThen(Effect.fail(HOSTED_REFUSAL.UNAVAILABLE)));
}

function objectOf<A>(
  read: (value: UnparsedWireValue) => Result.Result<A, unknown>,
  object: UnparsedWireValue,
): A | undefined {
  const result = read(object);

  return Result.isSuccess(result) ? result.success : undefined;
}

const checkoutCompleted = Effect.fn("web/stripeCheckoutCompleted")(function* (
  environment: BillingEnvironmentValues,
  key: Redacted.Redacted,
  object: UnparsedWireValue,
) {
  const session = objectOf(readCheckout, object);

  if (
    session === undefined ||
    session.mode !== SETUP_MODE ||
    session.customer === null ||
    session.client_reference_id === null
  ) {
    return;
  }

  const customer = session.customer;
  const workspaceId = session.client_reference_id;

  const card =
    session.setup_intent === null
      ? null
      : yield* setupIntentPaymentMethod(key, session.setup_intent);

  if (card !== null) yield* setDefaultPaymentMethod(key, customer, card);

  const standing = Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(workspaceBilling(workspaceId)),
  );

  if (standing?.stripeCustomerId === customer) return;

  if (environment.metronome === undefined) {
    yield* Effect.logError(
      "a workspace set billing up, but no Metronome account is configured to link",
    );

    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  const now = new Date(yield* Clock.currentTimeMillis);

  const contract = yield* workspaceContract(environment.metronome, workspaceId, standing, now).pipe(
    Effect.tapError((failure) =>
      failure instanceof MetronomeCallFailed
        ? Effect.void
        : Effect.logError("a workspace's Metronome contract could not be recorded"),
    ),
    Effect.mapError((failure) =>
      failure instanceof MetronomeCallFailed ? failure : HOSTED_REFUSAL.UNAVAILABLE,
    ),
  );

  yield* linkMetronomeToStripe(environment.metronome, { ...contract, stripeCustomerId: customer });
  yield* hostedStoreOrUnavailable(recordStripeCustomer(workspaceId, customer));
});

const customerUpdated = Effect.fn("web/stripeCustomerUpdated")(function* (
  key: Redacted.Redacted,
  object: UnparsedWireValue,
) {
  const customer = objectOf(readCustomer, object);

  if (customer === undefined || customer.invoice_settings.default_payment_method !== null) return;
  const known = yield* hostedStoreOrUnavailable(workspaceBillingOfStripeCustomer(customer.id));

  if (Option.isNone(known)) return;
  const newest = yield* newestPaymentMethod(key, customer.id);

  if (newest !== null) yield* setDefaultPaymentMethod(key, customer.id, newest);
});

const invoiceSettled = Effect.fn("web/stripeInvoiceSettled")(function* (
  object: UnparsedWireValue,
  blockedAt: Date | null,
) {
  const customer = objectOf(readInvoice, object)?.customer;

  if (customer == null) return;
  yield* hostedStoreOrUnavailable(setStripeCustomerBlocked(customer, blockedAt));
});

const deliveryEndpoint = /* @__PURE__ */ Effect.fn("web/stripeWebhookEndpoint")(
  function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    | HttpServerRequest.HttpServerRequest
    | BillingEnvironment
    | DatabaseServices
    | HttpClient.HttpClient
  > {
    const request = yield* HttpServerRequest.HttpServerRequest;

    if (request.method !== HTTP_METHOD.POST) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const environment = yield* BillingEnvironment;

    if (environment.stripeWebhookSecret === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    }

    const body = yield* readBodyBytesEffect(MAXIMUM_DELIVERY_BYTES);

    const now = yield* Clock.currentTimeMillis;

    if (!signatureHolds(request, body, environment.stripeWebhookSecret, now)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    }

    const read = readEvent(yield* parseJsonBytes(body));

    if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    const event = read.success;
    // SAFETY: the object is a JSON value of the parsed body; each event's own schema reads it.
    const object = event.data.object as UnparsedWireValue;
    const key = environment.stripeSecretKey;

    if (!environment.live || key === undefined) return hostedJsonResponse(200, { received: true });

    const handled = Effect.gen(function* () {
      if (event.type === STRIPE_EVENT.CHECKOUT_COMPLETED) {
        yield* checkoutCompleted(environment, key, object);
      } else if (event.type === STRIPE_EVENT.CUSTOMER_UPDATED) {
        yield* customerUpdated(key, object);
      } else if (event.type === STRIPE_EVENT.INVOICE_UNCOLLECTIBLE) {
        yield* invoiceSettled(object, new Date(now));
      } else if (event.type === STRIPE_EVENT.INVOICE_PAID) {
        yield* invoiceSettled(object, null);
      }
    });

    yield* handled.pipe(
      Effect.catchIf(
        (failure): failure is StripeCallFailed | MetronomeCallFailed =>
          failure instanceof StripeCallFailed || failure instanceof MetronomeCallFailed,
        stepFailed,
      ),
    );

    return hostedJsonResponse(200, { received: true });
  },
);

export function stripeWebhookApp(): WebRoutes<
  BillingEnvironment | DatabaseServices | HttpClient.HttpClient
> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, STRIPE_WEBHOOK_PATH, hostedRefusing(deliveryEndpoint())),
    hostedNotFoundRoute,
  );
}
