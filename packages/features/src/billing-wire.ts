import { arrayReadingKnown, itemKind, literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { AGENT_PAYER } from "./agent-wire.js";
import { modelProviderSchema } from "./models-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const BILLING_USAGE_KIND = { SANDBOX_SESSION: "sandbox_session" } as const;

export const BILLING_QUERY = {
  WORKSPACE_ID: "workspaceId",
  MONTH: "month",
  FROM: "from",
  TO: "to",
  USER_ID: "userId",
  PROVIDER: "provider",
} as const;

export const BILLING_RANGE_MAX_DAYS = 90;

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const billingMonthSchema = EffectSchema.String.check(EffectSchema.isPattern(MONTH_PATTERN));

const billingDaySchema = EffectSchema.String.check(EffectSchema.isPattern(DAY_PATTERN));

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

export const billingMonthRequestSchema = EffectSchema.Struct({
  [BILLING_QUERY.WORKSPACE_ID]: workspaceIdSchema,
  [BILLING_QUERY.MONTH]: EffectSchema.optionalKey(billingMonthSchema),
});

export type BillingMonthRequest = typeof billingMonthRequestSchema.Type;

export const billingRangeRequestSchema = EffectSchema.Struct({
  [BILLING_QUERY.WORKSPACE_ID]: workspaceIdSchema,
  [BILLING_QUERY.MONTH]: EffectSchema.optionalKey(billingMonthSchema),
  [BILLING_QUERY.FROM]: EffectSchema.optionalKey(billingDaySchema),
  [BILLING_QUERY.TO]: EffectSchema.optionalKey(billingDaySchema),
  [BILLING_QUERY.USER_ID]: EffectSchema.optionalKey(EffectSchema.String),
  [BILLING_QUERY.PROVIDER]: EffectSchema.optionalKey(modelProviderSchema),
});

export type BillingRangeRequest = typeof billingRangeRequestSchema.Type;

export const billingActivityRequestSchema = EffectSchema.Struct({
  [BILLING_QUERY.WORKSPACE_ID]: workspaceIdSchema,
  [BILLING_QUERY.MONTH]: EffectSchema.optionalKey(billingMonthSchema),
  [BILLING_QUERY.FROM]: EffectSchema.optionalKey(billingDaySchema),
  [BILLING_QUERY.TO]: EffectSchema.optionalKey(billingDaySchema),
  [BILLING_QUERY.USER_ID]: EffectSchema.optionalKey(EffectSchema.String),
});

export type BillingActivityRequest = typeof billingActivityRequestSchema.Type;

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

export const BILLING_TOKEN_SOURCE = {
  INTERACTIVE: "interactive",
  MANAGER: "manager",
  AUTOMATION: "automation",
} as const;

export type BillingTokenSource = (typeof BILLING_TOKEN_SOURCE)[keyof typeof BILLING_TOKEN_SOURCE];

const billingTokenSourceSchema = literalsReadingUnknown(
  Object.values(BILLING_TOKEN_SOURCE),
  BILLING_TOKEN_SOURCE.INTERACTIVE,
);

export const BILLING_PLAN_PAYERS = [
  AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  AGENT_PAYER.GEMINI_SUBSCRIPTION,
] as const;

export type BillingPlanPayer = (typeof BILLING_PLAN_PAYERS)[number];

const tokenCountsFields = {
  inputTokens: EffectSchema.Number,
  outputTokens: EffectSchema.Number,
  cachedInputTokens: EffectSchema.Number,
};

export const billingTokensAnswerSchema = EffectSchema.Struct({
  month: EffectSchema.String,
  from: EffectSchema.String,
  to: EffectSchema.String,
  months: EffectSchema.Array(EffectSchema.String),
  generatedAt: EffectSchema.Number,
  days: EffectSchema.Array(
    EffectSchema.Struct({
      day: EffectSchema.String,
      userId: EffectSchema.String,
      model: EffectSchema.NullOr(EffectSchema.String),
      tokens: EffectSchema.Number,
    }),
  ),
  sandboxDays: EffectSchema.optionalKey(
    EffectSchema.Array(
      EffectSchema.Struct({
        day: EffectSchema.String,
        userId: EffectSchema.NullOr(EffectSchema.String),
        source: billingTokenSourceSchema,
        billedMinutes: EffectSchema.Number,
      }),
    ),
  ),
  repositories: EffectSchema.Array(
    EffectSchema.Struct({
      repository: EffectSchema.NullOr(EffectSchema.String),
      ...tokenCountsFields,
    }),
  ),
  sources: EffectSchema.optionalKey(
    EffectSchema.Array(
      EffectSchema.Struct({
        source: billingTokenSourceSchema,
        agents: EffectSchema.Number,
        turns: EffectSchema.Number,
        ...tokenCountsFields,
      }),
    ),
  ),
  agents: EffectSchema.Array(
    EffectSchema.Struct({
      agentId: EffectSchema.String,
      title: EffectSchema.NullOr(EffectSchema.String),
      repository: EffectSchema.NullOr(EffectSchema.String),
      userId: EffectSchema.String,
      ...tokenCountsFields,
    }),
  ),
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
  plans: EffectSchema.optionalKey(
    arrayReadingKnown(
      EffectSchema.Struct({
        userId: EffectSchema.String,
        payer: itemKind(EffectSchema.Literals(BILLING_PLAN_PAYERS)),
        tokens: EffectSchema.Number,
        unpricedTokens: EffectSchema.Number,
        listPriceMicroUsd: EffectSchema.NullOr(EffectSchema.Number),
      }),
    ),
  ),
});

export type BillingTokensAnswer = typeof billingTokensAnswerSchema.Type;

const activityCountsFields = {
  agentsStarted: EffectSchema.Number,
  pullRequestsMerged: EffectSchema.Number,
};

export const billingActivityAnswerSchema = EffectSchema.Struct({
  month: EffectSchema.String,
  from: EffectSchema.String,
  to: EffectSchema.String,
  ...activityCountsFields,
  generatedAt: EffectSchema.Number,
  calendar: EffectSchema.Array(
    EffectSchema.Struct({ day: EffectSchema.String, agentsStarted: EffectSchema.Number }),
  ),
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
