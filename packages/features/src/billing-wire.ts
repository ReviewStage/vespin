import { Schema as EffectSchema } from "effect";
import { workspaceIdSchema } from "./task-wire.js";

export const BILLING_USAGE_KIND = { SANDBOX_SESSION: "sandbox_session" } as const;

export const BILLING_QUERY = { WORKSPACE_ID: "workspaceId", MONTH: "month" } as const;

/** A UTC calendar month, as `YYYY-MM`. */
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A UTC calendar month the ledger is read over, as `YYYY-MM`. */
const billingMonthSchema = EffectSchema.String.check(EffectSchema.isPattern(MONTH_PATTERN));

export const billingStatusAnswerSchema = EffectSchema.Struct({
  live: EffectSchema.Boolean,
  setUp: EffectSchema.Boolean,
  blocked: EffectSchema.Boolean,
  usage: EffectSchema.Array(
    EffectSchema.Struct({ kind: EffectSchema.String, amountMicroUsd: EffectSchema.Number }),
  ),
  includedMicroUsd: EffectSchema.Number,
  owedMicroUsd: EffectSchema.Number,
});

export type BillingStatusAnswer = typeof billingStatusAnswerSchema.Type;

/**
 * What each member's usage cost the workspace this month, as the ledger
 * totals it: every member's to an owner or admin, the usage that was no
 * member's (a drive's fill) under a null id, and the reader's own alone to
 * any other member, so the rows an owner reads sum to the month's total.
 */
export const billingMemberUsageAnswerSchema = EffectSchema.Struct({
  live: EffectSchema.Boolean,
  members: EffectSchema.Array(
    EffectSchema.Struct({
      userId: EffectSchema.NullOr(EffectSchema.String),
      amountMicroUsd: EffectSchema.Number,
    }),
  ),
});

export type BillingMemberUsageAnswer = typeof billingMemberUsageAnswerSchema.Type;

/** A read of one UTC month of a workspace's usage: the workspace, and the month, this one where none is named. */
export const billingMonthRequestSchema = EffectSchema.Struct({
  [BILLING_QUERY.WORKSPACE_ID]: workspaceIdSchema,
  [BILLING_QUERY.MONTH]: EffectSchema.optionalKey(billingMonthSchema),
});

export type BillingMonthRequest = typeof billingMonthRequestSchema.Type;

/**
 * A UTC month of the workspace's usage day by day, as the ledger totals it:
 * each member's charges on each day they had any, the usage that was no
 * member's (a drive's fill) under a null id, to an owner or admin, and the
 * reader's own alone to any other member. `months` lists the months to
 * read, the newest first: each from the first with usage through this one,
 * and the month read; `generatedAt` is when it was read, in milliseconds, which names
 * the day still counting.
 */
export const billingDailyUsageAnswerSchema = EffectSchema.Struct({
  live: EffectSchema.Boolean,
  month: EffectSchema.String,
  months: EffectSchema.Array(EffectSchema.String),
  generatedAt: EffectSchema.Number,
  days: EffectSchema.Array(
    EffectSchema.Struct({
      day: EffectSchema.String,
      userId: EffectSchema.NullOr(EffectSchema.String),
      amountMicroUsd: EffectSchema.Number,
    }),
  ),
});

export type BillingDailyUsageAnswer = typeof billingDailyUsageAnswerSchema.Type;

/**
 * A UTC month of the workspace's usage by where it went, as the ledger
 * totals it: each repository its agents ran in, the sessions of none on
 * record under a null one, so the rows sum to the month's total, and the
 * month's most costly agents, the most first; every member's to an owner or
 * admin, and the reader's own alone to any other member. Each row carries
 * its sessions' count and billed minutes beside their amount.
 */
export const billingBreakdownAnswerSchema = EffectSchema.Struct({
  month: EffectSchema.String,
  repositories: EffectSchema.Array(
    EffectSchema.Struct({
      repository: EffectSchema.NullOr(EffectSchema.String),
      amountMicroUsd: EffectSchema.Number,
      sessions: EffectSchema.Number,
      billedMinutes: EffectSchema.Number,
    }),
  ),
  agents: EffectSchema.Array(
    EffectSchema.Struct({
      agentId: EffectSchema.String,
      title: EffectSchema.NullOr(EffectSchema.String),
      taskId: EffectSchema.NullOr(EffectSchema.String),
      repository: EffectSchema.NullOr(EffectSchema.String),
      userId: EffectSchema.String,
      amountMicroUsd: EffectSchema.Number,
      sessions: EffectSchema.Number,
      billedMinutes: EffectSchema.Number,
    }),
  ),
});

export type BillingBreakdownAnswer = typeof billingBreakdownAnswerSchema.Type;

/**
 * A UTC month of the tokens the workspace's agents and their workers used,
 * by member and model, as each settled turn recorded them: every member's
 * to an owner or admin, the reader's own alone to any other member. Each
 * row's `listPriceMicroUsd` is what its tokens come to at the model
 * catalog's list prices, an estimate and never a charge, since tokens run
 * on members' own plans and keys; null where the catalog names no price.
 */
export const billingTokensAnswerSchema = EffectSchema.Struct({
  month: EffectSchema.String,
  rows: EffectSchema.Array(
    EffectSchema.Struct({
      userId: EffectSchema.String,
      model: EffectSchema.NullOr(EffectSchema.String),
      turns: EffectSchema.Number,
      inputTokens: EffectSchema.Number,
      outputTokens: EffectSchema.Number,
      cachedInputTokens: EffectSchema.Number,
      cacheWriteTokens: EffectSchema.Number,
      reasoningTokens: EffectSchema.Number,
      listPriceMicroUsd: EffectSchema.NullOr(EffectSchema.Number),
    }),
  ),
});

export type BillingTokensAnswer = typeof billingTokensAnswerSchema.Type;

/** One row of a month's work: how many coding agents were started and how many pull requests they merged. */
const activityCountsFields = {
  agentsStarted: EffectSchema.Number,
  pullRequestsMerged: EffectSchema.Number,
};

/**
 * A UTC month of the workspace's work: the coding agents its members
 * started in it and the pull requests their agents merged in it, by member
 * and by repository, and in all, a pull request linked to agents of two
 * members counting once in all; every member's to an owner or admin, the
 * reader's own alone to any other member. Only what is still on record
 * counts: an agent deleted with its task takes its pull requests with it.
 */
export const billingActivityAnswerSchema = EffectSchema.Struct({
  month: EffectSchema.String,
  ...activityCountsFields,
  members: EffectSchema.Array(
    EffectSchema.Struct({ userId: EffectSchema.String, ...activityCountsFields }),
  ),
  repositories: EffectSchema.Array(
    EffectSchema.Struct({
      repository: EffectSchema.NullOr(EffectSchema.String),
      ...activityCountsFields,
    }),
  ),
});

export type BillingActivityAnswer = typeof billingActivityAnswerSchema.Type;

export const billingSessionRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

export const billingSessionAnswerSchema = EffectSchema.Struct({
  url: EffectSchema.String,
});

export type BillingSessionAnswer = typeof billingSessionAnswerSchema.Type;
