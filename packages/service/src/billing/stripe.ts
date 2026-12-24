import type { UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Data, Effect, Redacted, Result, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { EXCESS_KEYS } from "../core.js";

const STRIPE = {
  BASE_URL: "https://api.stripe.com",
  CHECKOUT_SESSIONS_PATH: "/v1/checkout/sessions",
  PORTAL_SESSIONS_PATH: "/v1/billing_portal/sessions",
  SETUP_INTENTS_PATH: "/v1/setup_intents",
  CUSTOMERS_PATH: "/v1/customers",
  INVOICES_PATH: "/v1/invoices",
} as const;

const SETUP_SESSION = {
  MODE: "setup",
  CURRENCY: "usd",
  CUSTOMER_CREATION: "always",
} as const;

const INVOICE_UNCOLLECTIBLE = "uncollectible";

const MESSAGE_LIMIT = 300;

export class StripeCallFailed extends Data.TaggedError("StripeCallFailed")<{
  readonly path: string;
  readonly status: number | undefined;
  readonly message: string;
}> {}

type StripeForm = readonly (readonly [string, string])[];

const UrlSchema = Schema.Struct({ url: Schema.String });

const readUrl = readEither(UrlSchema, { excess: EXCESS_KEYS.DROP });

const SetupIntentSchema = Schema.Struct({ payment_method: Schema.NullOr(Schema.String) });

const readSetupIntent = readEither(SetupIntentSchema, { excess: EXCESS_KEYS.DROP });

const PaymentMethodsSchema = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id: Schema.String })),
});

const readPaymentMethods = readEither(PaymentMethodsSchema, { excess: EXCESS_KEYS.DROP });

const InvoicesSchema = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id: Schema.String })),
});

const readInvoices = readEither(InvoicesSchema, { excess: EXCESS_KEYS.DROP });

const ErrorSchema = Schema.Struct({
  error: Schema.Struct({ type: Schema.String, message: Schema.optionalKey(Schema.String) }),
});

const readError = readEither(ErrorSchema, { excess: EXCESS_KEYS.DROP });

function jsonOrNothing(body: string): UnparsedWireValue {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function stripeRequest(
  key: Redacted.Redacted,
  request: HttpClientRequest.HttpClientRequest,
  path: string,
): Effect.Effect<UnparsedWireValue, StripeCallFailed, HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const response = yield* HttpClient.execute(
      HttpClientRequest.bearerToken(request, Redacted.value(key)),
    ).pipe(
      Effect.mapError(
        (error) => new StripeCallFailed({ path, status: undefined, message: error.reason._tag }),
      ),
    );

    const read = jsonOrNothing(yield* response.text.pipe(Effect.orElseSucceed(() => "")));

    if (response.status >= 200 && response.status < 300) return read;
    const refusal = readError(read);

    return yield* new StripeCallFailed({
      path,
      status: response.status,
      message: Result.isSuccess(refusal)
        ? `${refusal.success.error.type}: ${refusal.success.error.message ?? ""}`.slice(
            0,
            MESSAGE_LIMIT,
          )
        : "",
    });
  });
}

function stripePost(key: Redacted.Redacted, path: string, form: StripeForm) {
  return stripeRequest(
    key,
    HttpClientRequest.bodyUrlParams(HttpClientRequest.post(`${STRIPE.BASE_URL}${path}`), form),
    path,
  );
}

function stripeGet(key: Redacted.Redacted, path: string, query: StripeForm = []) {
  return stripeRequest(
    key,
    HttpClientRequest.setUrlParams(HttpClientRequest.get(`${STRIPE.BASE_URL}${path}`), query),
    path,
  );
}

function readAnswer<A>(
  path: string,
  read: (input: UnparsedWireValue) => Result.Result<A, unknown>,
  answer: UnparsedWireValue,
): Effect.Effect<A, StripeCallFailed> {
  const result = read(answer);

  return Result.isSuccess(result)
    ? Effect.succeed(result.success)
    : Effect.fail(new StripeCallFailed({ path, status: undefined, message: "unreadable answer" }));
}

export const createSetupCheckout = Effect.fn("web/createStripeSetupCheckout")(function* (
  key: Redacted.Redacted,
  session: {
    readonly workspaceId: string;
    readonly stripeCustomerId: string | null;
    readonly returnUrl: string;
  },
) {
  const form: StripeForm = [
    ["mode", SETUP_SESSION.MODE],
    ["currency", SETUP_SESSION.CURRENCY],
    ["client_reference_id", session.workspaceId],
    ["success_url", session.returnUrl],
    ["cancel_url", session.returnUrl],
    session.stripeCustomerId === null
      ? ["customer_creation", SETUP_SESSION.CUSTOMER_CREATION]
      : ["customer", session.stripeCustomerId],
  ];

  const answer = yield* stripePost(key, STRIPE.CHECKOUT_SESSIONS_PATH, form);

  return (yield* readAnswer(STRIPE.CHECKOUT_SESSIONS_PATH, readUrl, answer)).url;
});

export const createPortalSession = Effect.fn("web/createStripePortalSession")(function* (
  key: Redacted.Redacted,
  stripeCustomerId: string,
  returnUrl: string,
) {
  const answer = yield* stripePost(key, STRIPE.PORTAL_SESSIONS_PATH, [
    ["customer", stripeCustomerId],
    ["return_url", returnUrl],
  ]);

  return (yield* readAnswer(STRIPE.PORTAL_SESSIONS_PATH, readUrl, answer)).url;
});

export const setupIntentPaymentMethod = Effect.fn("web/stripeSetupIntentPaymentMethod")(function* (
  key: Redacted.Redacted,
  setupIntentId: string,
) {
  const path = `${STRIPE.SETUP_INTENTS_PATH}/${encodeURIComponent(setupIntentId)}`;
  const answer = yield* stripeGet(key, path);

  return (yield* readAnswer(path, readSetupIntent, answer)).payment_method;
});

export const newestPaymentMethod = Effect.fn("web/stripeNewestPaymentMethod")(function* (
  key: Redacted.Redacted,
  stripeCustomerId: string,
) {
  const path = `${STRIPE.CUSTOMERS_PATH}/${encodeURIComponent(stripeCustomerId)}/payment_methods`;
  const answer = yield* stripeGet(key, path, [["limit", "1"]]);

  return (yield* readAnswer(path, readPaymentMethods, answer)).data[0]?.id ?? null;
});

export const hasUncollectibleInvoice = Effect.fn("web/stripeHasUncollectibleInvoice")(function* (
  key: Redacted.Redacted,
  stripeCustomerId: string,
) {
  const answer = yield* stripeGet(key, STRIPE.INVOICES_PATH, [
    ["customer", stripeCustomerId],
    ["status", INVOICE_UNCOLLECTIBLE],
    ["limit", "1"],
  ]);

  return (yield* readAnswer(STRIPE.INVOICES_PATH, readInvoices, answer)).data.length > 0;
});

export const setDefaultPaymentMethod = Effect.fn("web/stripeSetDefaultPaymentMethod")(function* (
  key: Redacted.Redacted,
  stripeCustomerId: string,
  paymentMethodId: string,
) {
  yield* stripePost(key, `${STRIPE.CUSTOMERS_PATH}/${encodeURIComponent(stripeCustomerId)}`, [
    ["invoice_settings[default_payment_method]", paymentMethodId],
  ]);
});
