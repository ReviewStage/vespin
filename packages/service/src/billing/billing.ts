import type { DatabaseServices } from "@repo/database/core/query";
import {
  earliestWorkspaceUsage,
  workspaceMonthDayTotals,
  workspaceMonthMemberTotals,
  workspaceMonthRepositoryTotals,
  workspaceMonthTopAgents,
  workspaceMonthTotals,
} from "@repo/database/models/usage-charges";
import {
  workspaceMonthAgentsStarted,
  workspaceMonthMergedPullRequests,
} from "@repo/database/models/workspace-activity";
import { workspaceBilling } from "@repo/database/models/workspace-billing";
import {
  type WorkspaceTokenTotal,
  workspaceMonthTokenTotals,
} from "@repo/database/models/workspace-token-usage";
import { billableMicroUsd, INCLUDED_USAGE_MICRO_USD } from "@repo/database/usage-vocabulary";
import type {
  BillingActivityAnswer,
  BillingBreakdownAnswer,
  BillingDailyUsageAnswer,
  BillingMemberUsageAnswer,
  BillingSessionAnswer,
  BillingStatusAnswer,
  BillingTokensAnswer,
} from "@repo/features/billing-wire";
import { standardModelIdOf } from "@repo/features/models-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Clock, Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { answeredWorkspace, managedWorkspace } from "../accounts/workspace-access.js";
import { costOfTurns } from "../agents/coder-host/usage.js";
import { deploymentOrigin } from "../deployment-origin.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { ModelCatalog, type OfferedModel } from "../providers/model-catalog.js";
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

type TokenRow = BillingTokensAnswer["rows"][number];

const MICRO_USD_PER_USD = 1_000_000;

/**
 * A member's tokens on a model at the catalog's list prices, in
 * micro-dollars, and under the model its steps were billed at: a fast
 * version's at its base model's where its fast steps were refused, as the
 * agent's own total prices them (`../agents/coder-host/usage.ts`).
 */
function pricedTokenRow(row: WorkspaceTokenTotal, offered: readonly OfferedModel[]): TokenRow {
  const usage = {
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cachedInputTokens: row.cachedInputTokens,
    reasoningTokens: row.reasoningTokens,
    cacheWriteTokens: row.cacheWriteTokens,
  };

  const usd = costOfTurns([{ model: row.model, fastRefused: row.fastRefused, usage }], offered);

  return {
    userId: row.userId,
    model: row.model !== null && row.fastRefused ? standardModelIdOf(row.model) : row.model,
    turns: row.turns,
    ...usage,
    listPriceMicroUsd: usd === undefined ? null : Math.round(usd * MICRO_USD_PER_USD),
  };
}

/** Rows of one member on one model summed, as a fast version's refused turns land on its base model beside its plain ones; a price only where every part has one. */
function mergedTokenRows(rows: readonly TokenRow[]): readonly TokenRow[] {
  const merged = new Map<string, Map<string | null, TokenRow>>();

  for (const row of rows) {
    const ofMember = merged.get(row.userId) ?? new Map<string | null, TokenRow>();
    const held = ofMember.get(row.model);

    ofMember.set(
      row.model,
      held === undefined
        ? row
        : {
            ...row,
            turns: held.turns + row.turns,
            inputTokens: held.inputTokens + row.inputTokens,
            outputTokens: held.outputTokens + row.outputTokens,
            cachedInputTokens: held.cachedInputTokens + row.cachedInputTokens,
            cacheWriteTokens: held.cacheWriteTokens + row.cacheWriteTokens,
            reasoningTokens: held.reasoningTokens + row.reasoningTokens,
            listPriceMicroUsd:
              held.listPriceMicroUsd === null || row.listPriceMicroUsd === null
                ? null
                : held.listPriceMicroUsd + row.listPriceMicroUsd,
          },
    );
    merged.set(row.userId, ofMember);
  }

  return [...merged.values()].flatMap((ofMember) => [...ofMember.values()]);
}

/**
 * A UTC month's tokens by member and model, this month where none is named,
 * from each settled turn's recorded usage: an owner or admin reads every
 * member's, and any other member their own alone. Each row is priced at the
 * model catalog's list prices as an estimate; a catalog that cannot be read
 * leaves every row unpriced rather than failing the tokens.
 */
export const billingTokens = Effect.fn("web/billingTokens")(function* (
  userId: string,
  workspaceId: string,
  month: string | undefined,
): Effect.fn.Return<BillingTokensAnswer, HostedRefusal, DatabaseServices | ModelCatalog> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const now = yield* Clock.currentTimeMillis;
  const member = managesWorkspace(workspace) ? null : userId;
  const read = month ?? utcMonthName(new Date(now));
  const catalog = yield* ModelCatalog;

  const totals = yield* hostedStoreOrUnavailable(
    workspaceMonthTokenTotals(workspace.id, utcMonthStart(read), member),
  );

  const offered = Result.getOrElse(yield* Effect.result(catalog.read), () => []);

  return {
    month: read,
    rows: mergedTokenRows(totals.map((row) => pricedTokenRow(row, offered))),
  };
});

/** A month's counts of work, growing as rows are added onto them. */
interface ActivityCounts {
  agentsStarted: number;
  pullRequestsMerged: number;
}

/** The counts kept under the key, begun at none. */
function countsUnder<Key>(totals: Map<Key, ActivityCounts>, key: Key): ActivityCounts {
  const held = totals.get(key) ?? { agentsStarted: 0, pullRequestsMerged: 0 };
  totals.set(key, held);

  return held;
}

/**
 * A UTC month's work, this month where none is named: the coding agents
 * started and the pull requests merged, by member, by repository, and in
 * all; an owner or admin reads every member's, and any other member their
 * own alone. A repository is told apart by its name in any case, as GitHub
 * names it, so an agent's spelling and a pull request's land on one row;
 * a pull request counts once in all and once under its repository, though
 * agents of two members are linked to it.
 */
export const billingActivity = Effect.fn("web/billingActivity")(function* (
  userId: string,
  workspaceId: string,
  month: string | undefined,
): Effect.fn.Return<BillingActivityAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);
  const now = yield* Clock.currentTimeMillis;
  const member = managesWorkspace(workspace) ? null : userId;
  const read = month ?? utcMonthName(new Date(now));
  const start = utcMonthStart(read);

  const started = yield* hostedStoreOrUnavailable(
    workspaceMonthAgentsStarted(workspace.id, start, member),
  );

  const merged = yield* hostedStoreOrUnavailable(
    workspaceMonthMergedPullRequests(workspace.id, start, member),
  );

  const byMember = new Map<string, ActivityCounts>();
  const byRepository = new Map<string | null, ActivityCounts>();
  // The first spelling each repository was met in, keyed by its name in lower case.
  const spelled = new Map<string, string>();

  const repositoryKey = (repository: string | null) => {
    if (repository === null) return null;
    const key = repository.toLowerCase();

    if (!spelled.has(key)) spelled.set(key, repository);

    return key;
  };

  for (const row of started) {
    countsUnder(byMember, row.userId).agentsStarted += row.agents;
    countsUnder(byRepository, repositoryKey(row.repository)).agentsStarted += row.agents;
  }

  // Each pull request met, by its repository's key and its number, in all and under each member.
  const counted = new Map<string, Set<number>>();
  const countedOf = new Map<string, Map<string, Set<number>>>();

  for (const row of merged) {
    const key = repositoryKey(row.repository) ?? "";
    const ofMember = countedOf.get(row.userId) ?? new Map<string, Set<number>>();
    const memberNumbers = ofMember.get(key) ?? new Set<number>();
    const numbers = counted.get(key) ?? new Set<number>();

    ofMember.set(key, memberNumbers);
    countedOf.set(row.userId, ofMember);
    counted.set(key, numbers);

    // Note that a member's two agents may name one repository in two cases, which is still one pull request.
    if (!memberNumbers.has(row.number)) {
      memberNumbers.add(row.number);
      countsUnder(byMember, row.userId).pullRequestsMerged += 1;
    }

    if (!numbers.has(row.number)) {
      numbers.add(row.number);
      countsUnder(byRepository, key).pullRequestsMerged += 1;
    }
  }

  return {
    month: read,
    agentsStarted: started.reduce((sum, row) => sum + row.agents, 0),
    pullRequestsMerged: [...counted.values()].reduce((sum, numbers) => sum + numbers.size, 0),
    members: [...byMember].map(([each, counts]) => ({ userId: each, ...counts })),
    repositories: [...byRepository].map(([key, counts]) => ({
      repository: key === null ? null : (spelled.get(key) ?? key),
      ...counts,
    })),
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
