import { Config, Context, Effect, Layer, Option, type Redacted } from "effect";
import { text } from "../core.js";
import { presentSecret } from "../environment.js";

export const BILLING_ENVIRONMENT = {
  BILLING_LIVE: "BILLING_LIVE",
  STRIPE_SECRET_KEY: "STRIPE_SECRET_KEY",
  STRIPE_WEBHOOK_SECRET: "STRIPE_WEBHOOK_SECRET",
  BILLING_EXEMPT_WORKSPACE_ID: "BILLING_EXEMPT_WORKSPACE_ID",
} as const;

const SWITCHED_ON = "true";

export interface BillingEnvironmentValues {
  readonly live: boolean;
  readonly stripeSecretKey: Redacted.Redacted | undefined;
  readonly stripeWebhookSecret: Redacted.Redacted | undefined;
  readonly exemptWorkspaceId: string | undefined;
}

function switchedOn(read: Option.Option<string>): boolean {
  return text(Option.getOrUndefined(read))?.toLowerCase() === SWITCHED_ON;
}

export class BillingEnvironment extends Context.Service<
  BillingEnvironment,
  BillingEnvironmentValues
>()("BillingEnvironment") {}

export const billingEnvironment = Layer.effect(
  BillingEnvironment,
  Effect.map(
    Config.all({
      live: Config.option(Config.String(BILLING_ENVIRONMENT.BILLING_LIVE)),
      stripeSecretKey: Config.option(Config.Redacted(BILLING_ENVIRONMENT.STRIPE_SECRET_KEY)),
      stripeWebhookSecret: Config.option(
        Config.Redacted(BILLING_ENVIRONMENT.STRIPE_WEBHOOK_SECRET),
      ),
      exemptWorkspaceId: Config.option(
        Config.String(BILLING_ENVIRONMENT.BILLING_EXEMPT_WORKSPACE_ID),
      ),
    }),
    (read) => {
      const values: BillingEnvironmentValues = {
        live: switchedOn(read.live),
        stripeSecretKey: presentSecret(read.stripeSecretKey),
        stripeWebhookSecret: presentSecret(read.stripeWebhookSecret),
        exemptWorkspaceId: text(Option.getOrUndefined(read.exemptWorkspaceId)),
      };

      return values;
    },
  ),
);
