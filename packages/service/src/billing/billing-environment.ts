import { Config, Context, Effect, Layer, Option, Redacted } from "effect";
import { text } from "../core.js";

export const BILLING_ENVIRONMENT = {
  BILLING_LIVE: "BILLING_LIVE",
  METRONOME_API_TOKEN: "METRONOME_API_TOKEN",
  METRONOME_RATE_CARD_ID: "METRONOME_RATE_CARD_ID",
  METRONOME_CREDIT_PRODUCT_ID: "METRONOME_CREDIT_PRODUCT_ID",
  METRONOME_WEBHOOK_SECRET: "METRONOME_WEBHOOK_SECRET",
  STRIPE_SECRET_KEY: "STRIPE_SECRET_KEY",
  STRIPE_WEBHOOK_SECRET: "STRIPE_WEBHOOK_SECRET",
  BILLING_EXEMPT_WORKSPACE_ID: "BILLING_EXEMPT_WORKSPACE_ID",
} as const;

const LIVE = "true";

export interface MetronomeAccount {
  readonly apiToken: Redacted.Redacted;
  readonly rateCardId: string;
  readonly creditProductId: string;
}

export interface BillingEnvironmentValues {
  readonly live: boolean;
  readonly metronome: MetronomeAccount | undefined;
  readonly metronomeWebhookSecret: Redacted.Redacted | undefined;
  readonly stripeSecretKey: Redacted.Redacted | undefined;
  readonly stripeWebhookSecret: Redacted.Redacted | undefined;
  readonly exemptWorkspaceId: string | undefined;
}

export class BillingEnvironment extends Context.Service<
  BillingEnvironment,
  BillingEnvironmentValues
>()("BillingEnvironment") {}

function presentSecret(read: Option.Option<Redacted.Redacted>): Redacted.Redacted | undefined {
  const value = text(Option.getOrUndefined(Option.map(read, Redacted.value)));

  return value === undefined ? undefined : Redacted.make(value);
}

export const billingEnvironment = Layer.effect(
  BillingEnvironment,
  Effect.map(
    Config.all({
      live: Config.option(Config.String(BILLING_ENVIRONMENT.BILLING_LIVE)),
      apiToken: Config.option(Config.Redacted(BILLING_ENVIRONMENT.METRONOME_API_TOKEN)),
      rateCardId: Config.option(Config.String(BILLING_ENVIRONMENT.METRONOME_RATE_CARD_ID)),
      creditProductId: Config.option(
        Config.String(BILLING_ENVIRONMENT.METRONOME_CREDIT_PRODUCT_ID),
      ),
      webhookSecret: Config.option(Config.Redacted(BILLING_ENVIRONMENT.METRONOME_WEBHOOK_SECRET)),
      stripeSecretKey: Config.option(Config.Redacted(BILLING_ENVIRONMENT.STRIPE_SECRET_KEY)),
      stripeWebhookSecret: Config.option(
        Config.Redacted(BILLING_ENVIRONMENT.STRIPE_WEBHOOK_SECRET),
      ),
      exemptWorkspaceId: Config.option(
        Config.String(BILLING_ENVIRONMENT.BILLING_EXEMPT_WORKSPACE_ID),
      ),
    }),
    (read) => {
      const apiToken = presentSecret(read.apiToken);
      const rateCardId = text(Option.getOrUndefined(read.rateCardId));
      const creditProductId = text(Option.getOrUndefined(read.creditProductId));

      const values: BillingEnvironmentValues = {
        live: text(Option.getOrUndefined(read.live))?.toLowerCase() === LIVE,
        metronome:
          apiToken === undefined || rateCardId === undefined || creditProductId === undefined
            ? undefined
            : { apiToken, rateCardId, creditProductId },
        metronomeWebhookSecret: presentSecret(read.webhookSecret),
        stripeSecretKey: presentSecret(read.stripeSecretKey),
        stripeWebhookSecret: presentSecret(read.stripeWebhookSecret),
        exemptWorkspaceId: text(Option.getOrUndefined(read.exemptWorkspaceId)),
      };

      return values;
    },
  ),
);
