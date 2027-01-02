import { Schema as EffectSchema } from "effect";
import { itemKind, literalsReadingUnknown, optionalReadingUnknown } from "../lenient-read.js";

export const INTEGRATION_PROVIDER = {
  EXECUTOR: "executor",
  GITHUB: "github",
  GMAIL: "gmail",
  GOOGLE_CALENDAR: "google-calendar",
  GOOGLE_DRIVE: "google-drive",
  GRANOLA: "granola",
  LINEAR: "linear",
  LUMA: "luma",
  MERCURY: "mercury",
  NEON: "neon",
  NOTION: "notion",
  POSTHOG: "posthog",
  RESEND: "resend",
  SENTRY: "sentry",
  SLACK: "slack",
  STRIPE: "stripe",
  SUPABASE: "supabase",
  VERCEL: "vercel",
  YCOMBINATOR: "ycombinator",
} as const;

export type IntegrationProvider = (typeof INTEGRATION_PROVIDER)[keyof typeof INTEGRATION_PROVIDER];

export const INTEGRATION_PROVIDER_LIST: readonly IntegrationProvider[] =
  Object.values(INTEGRATION_PROVIDER);

const isIntegrationProvider = EffectSchema.is(EffectSchema.Literals(INTEGRATION_PROVIDER_LIST));

export function integrationProviderFromWire(value: string | null): IntegrationProvider | undefined {
  return isIntegrationProvider(value) ? value : undefined;
}

export const integrationProviderSchema = EffectSchema.Literals(INTEGRATION_PROVIDER_LIST);

const CONNECTION_NAME_PATTERN = new RegExp(
  `^(${INTEGRATION_PROVIDER_LIST.join("|")})(?:-([2-9]|[1-9][0-9]{1,2}))?$`,
  "u",
);

export const integrationConnectionNameSchema = EffectSchema.String.check(
  EffectSchema.isPattern(CONNECTION_NAME_PATTERN),
);

export function integrationConnectionOf(
  name: string,
): { readonly provider: IntegrationProvider; readonly place: number } | undefined {
  const match = CONNECTION_NAME_PATTERN.exec(name);
  const provider = integrationProviderFromWire(match?.[1] ?? null);

  if (match === null || provider === undefined) return undefined;

  return { provider, place: match[2] === undefined ? 1 : Number(match[2]) };
}

export const INTEGRATION_STATUS = {
  CONNECTED: "connected",
  PENDING: "pending",
  EXPIRED: "expired",
  DISCONNECTED: "disconnected",
  UNAVAILABLE: "unavailable",
} as const;

export type IntegrationStatus = (typeof INTEGRATION_STATUS)[keyof typeof INTEGRATION_STATUS];

const integrationStatusSchema = literalsReadingUnknown(
  Object.values(INTEGRATION_STATUS),
  INTEGRATION_STATUS.DISCONNECTED,
);

export const INTEGRATION_QUERY = {
  CONNECTION: "connection",
  ADD: "add",
  WORKSPACE: "workspaceId",
} as const;

export const INTEGRATION_ADD_ACCOUNT = "true";

export const INTEGRATION_LABEL_MAX = 64;

export const integrationAccountSchema = EffectSchema.Struct({
  provider: integrationProviderSchema,
  connection: integrationConnectionNameSchema,
  label: EffectSchema.optionalKey(EffectSchema.String),
  status: integrationStatusSchema,
});

export type IntegrationAccount = typeof integrationAccountSchema.Type;

export const integrationRenameRequestSchema = EffectSchema.Struct({
  label: EffectSchema.Trim.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(INTEGRATION_LABEL_MAX),
  ),
});

const writtenTxid = EffectSchema.optionalKey(EffectSchema.String);

export const integrationAccountAnswerSchema = EffectSchema.Struct({
  account: optionalReadingUnknown(
    EffectSchema.Struct({
      ...integrationAccountSchema.fields,
      provider: itemKind(integrationProviderSchema),
    }),
  ),
  txid: writtenTxid,
});

export const INTEGRATION_SIGN_IN_FAILURE = {
  CANCELED: "canceled",
  ERROR: "error",
} as const;

const integrationSignInFailureSchema = EffectSchema.Struct({
  provider: integrationProviderSchema,
  connection: EffectSchema.optionalKey(integrationConnectionNameSchema),
  reason: EffectSchema.Literals(Object.values(INTEGRATION_SIGN_IN_FAILURE)),
  message: EffectSchema.optionalKey(EffectSchema.String),
});

export type IntegrationSignInFailure = typeof integrationSignInFailureSchema.Type;

export const integrationStatusesAnswerSchema = EffectSchema.Struct({
  integrations: EffectSchema.Record(integrationProviderSchema, integrationStatusSchema),
  accounts: EffectSchema.optionalKey(EffectSchema.Array(integrationAccountSchema)),
  addable: EffectSchema.optionalKey(EffectSchema.Array(integrationProviderSchema)),
  signInFailures: EffectSchema.optionalKey(EffectSchema.Array(integrationSignInFailureSchema)),
});

export const integrationStatusAnswerSchema = EffectSchema.Struct({
  status: integrationStatusSchema,
  txid: writtenTxid,
});

export const githubSignInAnswerSchema = EffectSchema.Struct({
  status: integrationStatusSchema,
  login: EffectSchema.optionalKey(EffectSchema.String),
});

export type GitHubSignInStanding = typeof githubSignInAnswerSchema.Type;

export const INTEGRATION_TOOLS_PROBLEM = {
  REFUSED: "refused",
  REJECTED: "rejected",
  UNREACHABLE: "unreachable",
  UNREADABLE: "unreadable",
} as const;

export type IntegrationToolsProblemReason =
  (typeof INTEGRATION_TOOLS_PROBLEM)[keyof typeof INTEGRATION_TOOLS_PROBLEM];

export const integrationToolsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    tools: EffectSchema.Array(
      EffectSchema.Struct({
        name: EffectSchema.String,
        description: EffectSchema.String,
      }),
    ),
  }),
  EffectSchema.Struct({
    problem: EffectSchema.Struct({
      reason: literalsReadingUnknown(
        Object.values(INTEGRATION_TOOLS_PROBLEM),
        INTEGRATION_TOOLS_PROBLEM.REJECTED,
      ),
      message: EffectSchema.optionalKey(EffectSchema.String),
    }),
  }),
]);

export type IntegrationToolsAnswer = typeof integrationToolsAnswerSchema.Type;

export const integrationConnectAnswerSchema = EffectSchema.Struct({
  url: EffectSchema.String.check(EffectSchema.isPattern(/^https:\/\/\S+$/)),
  connection: EffectSchema.optionalKey(integrationConnectionNameSchema),
  txid: writtenTxid,
});

export const integrationStatusesReadSchema = EffectSchema.Struct({
  integrations: EffectSchema.Record(EffectSchema.String, EffectSchema.String),
  accounts: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.Unknown)),
  addable: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.Unknown)),
  signInFailures: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.Unknown)),
});
