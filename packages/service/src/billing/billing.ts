import type { DatabaseServices } from "@repo/database/core/query";
import {
  earliestWorkspaceUsage,
  workspaceMonthDayTotals,
  workspaceMonthMemberTotals,
  workspaceMonthRepositoryTotals,
  workspaceMonthTopAgents,
  workspaceMonthTotals,
} from "@repo/database/models/usage-charges";
import { workspaceBilling } from "@repo/database/models/workspace-billing";
import { billableMicroUsd, INCLUDED_USAGE_MICRO_USD } from "@repo/database/usage-vocabulary";
import type {
  BillingBreakdownAnswer,
  BillingDailyUsageAnswer,
  BillingMemberUsageAnswer,
  BillingSessionAnswer,
  BillingStatusAnswer,
} from "@repo/features/billing-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Clock, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { answeredWorkspace, managedWorkspace } from "../accounts/workspace-access.js";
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

/**
 * This month's usage by member, from the same ledger read as the status's
 * total: an owner or admin reads every member's, the usage that was no
 * member's among them, and any other member reads their own alone.
 */
export const billingMemberUsage = Effect.fn("web/billingMemberUsage")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<
  BillingMemberUsageAnswer,
  HostedRefusal,
  DatabaseServices | BillingEnvironment
> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const { live } = yield* BillingEnvironment;
  const now = yield* Clock.currentTimeMillis;

  const totals = yield* hostedStoreOrUnavailable(
    workspaceMonthMemberTotals(workspace.id, new Date(now)),
  );

  return {
    live,
    members: managesWorkspace(workspace) ? totals : totals.filter((row) => row.userId === userId),
  };
});

/** The UTC month (`YYYY-MM`) the instant falls in. */
function utcMonthName(instant: Date): string {
  return instant.toISOString().slice(0, 7);
}

/** The first instant of the UTC month named `YYYY-MM`. */
function utcMonthStart(month: string): Date {
  return new Date(`${month}-01T00:00:00Z`);
}

/** Each UTC month (`YYYY-MM`) from the one `from` falls in through the one `through` falls in, the newest first. */
function monthsBetween(from: Date, through: Date): readonly string[] {
  const months: string[] = [];

  for (
    let at = utcMonthStart(utcMonthName(from));
    at <= through;
    at = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))
  ) {
    months.push(utcMonthName(at));
  }

  return months.toReversed();
}

/**
 * A UTC month's usage by day and member, this month where none is named,
 * from the same ledger the status totals: an owner or admin reads every
 * member's, the usage that was no member's among them, and any other member
 * reads their own alone, both the days and the first month there are any in.
 */
export const billingDailyUsage = Effect.fn("web/billingDailyUsage")(function* (
  userId: string,
  workspaceId: string,
  month: string | undefined,
): Effect.fn.Return<BillingDailyUsageAnswer, HostedRefusal, DatabaseServices | BillingEnvironment> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const { live } = yield* BillingEnvironment;
  const now = yield* Clock.currentTimeMillis;
  const member = managesWorkspace(workspace) ? null : userId;
  const current = utcMonthName(new Date(now));
  const read = month ?? current;

  const days = yield* hostedStoreOrUnavailable(
    workspaceMonthDayTotals(workspace.id, utcMonthStart(read), member),
  );

  const earliest = yield* hostedStoreOrUnavailable(earliestWorkspaceUsage(workspace.id, member));
  // Note that every month from the first charged through this one is offered, and the month read, though nothing is charged in some.
  const charged = monthsBetween(earliest ?? new Date(now), new Date(now));
  const months = [...new Set([...charged, read])].toSorted().toReversed();

  return { live, month: read, months, generatedAt: now, days };
});

/**
 * A UTC month's usage by repository and its most costly agents, this month
 * where none is named, from the same ledger the status totals: an owner or
 * admin reads every member's, and any other member reads their own alone.
 */
export const billingBreakdown = Effect.fn("web/billingBreakdown")(function* (
  userId: string,
  workspaceId: string,
  month: string | undefined,
): Effect.fn.Return<BillingBreakdownAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const now = yield* Clock.currentTimeMillis;
  const member = managesWorkspace(workspace) ? null : userId;
  const read = month ?? utcMonthName(new Date(now));
  const start = utcMonthStart(read);

  const repositories = yield* hostedStoreOrUnavailable(
    workspaceMonthRepositoryTotals(workspace.id, start, member),
  );

  const agents = yield* hostedStoreOrUnavailable(
    workspaceMonthTopAgents(workspace.id, start, member),
  );

  return { month: read, repositories, agents };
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
