import type { DatabaseServices } from "@repo/database/core/query";
import { workspaceMonthTotals } from "@repo/database/models/usage-charges";
import { workspaceBilling } from "@repo/database/models/workspace-billing";
import { billableMicroUsd, INCLUDED_USAGE_MICRO_USD } from "@repo/database/usage-vocabulary";
import type { BillingSessionAnswer, BillingStatusAnswer } from "@repo/features/billing-wire";
import { Clock, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { managedWorkspace } from "../accounts/workspace-access.js";
import { deploymentOrigin } from "../deployment-origin.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { BillingEnvironment } from "./billing-environment.js";
import { createPortalSession, createSetupCheckout, type StripeCallFailed } from "./stripe.js";

const RETURN_PATH = "/app";

function upstreamRefusal(failure: StripeCallFailed) {
  return Effect.as(
    Effect.logError(
      `Stripe refused a billing call: ${failure.path} answered ${failure.status ?? "nothing"}: ${failure.message}`,
    ),
    HOSTED_REFUSAL.UPSTREAM_ERROR,
  ).pipe(Effect.flip);
}

const liveStripe = Effect.fn("web/liveStripe")(function* () {
  const { live, stripeSecretKey } = yield* BillingEnvironment;
  const origin = deploymentOrigin();

  if (!live || stripeSecretKey === undefined || origin === undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  return { key: stripeSecretKey, returnUrl: `${origin}${RETURN_PATH}` };
});

export const billingStatus = Effect.fn("web/billingStatus")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<BillingStatusAnswer, HostedRefusal, DatabaseServices | BillingEnvironment> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const { live } = yield* BillingEnvironment;

  const billing = Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(workspaceBilling(workspace.id)),
  );

  const now = yield* Clock.currentTimeMillis;
  const usage = yield* hostedStoreOrUnavailable(workspaceMonthTotals(workspace.id, new Date(now)));
  const totalMicroUsd = usage.reduce((sum, each) => sum + each.amountMicroUsd, 0);

  return {
    live,
    setUp: billing?.stripeCustomerId != null,
    blocked: billing?.blockedAt != null,
    usage,
    includedMicroUsd: INCLUDED_USAGE_MICRO_USD,
    owedMicroUsd: billableMicroUsd(totalMicroUsd),
  };
});

export const billingSetup = Effect.fn("web/billingSetup")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<
  BillingSessionAnswer,
  HostedRefusal,
  DatabaseServices | BillingEnvironment | HttpClient.HttpClient
> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const stripe = yield* liveStripe();

  const billing = Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(workspaceBilling(workspace.id)),
  );

  const url = yield* createSetupCheckout(stripe.key, {
    workspaceId: workspace.id,
    stripeCustomerId: billing?.stripeCustomerId ?? null,
    returnUrl: stripe.returnUrl,
  }).pipe(Effect.catchTag("StripeCallFailed", upstreamRefusal));

  return { url };
});

export const billingPortal = Effect.fn("web/billingPortal")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<
  BillingSessionAnswer,
  HostedRefusal,
  DatabaseServices | BillingEnvironment | HttpClient.HttpClient
> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const stripe = yield* liveStripe();

  const billing = Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(workspaceBilling(workspace.id)),
  );

  if (billing?.stripeCustomerId == null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const url = yield* createPortalSession(
    stripe.key,
    billing.stripeCustomerId,
    stripe.returnUrl,
  ).pipe(Effect.catchTag("StripeCallFailed", upstreamRefusal));

  return { url };
});
