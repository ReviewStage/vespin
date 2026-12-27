import { Schema as EffectSchema, SchemaTransformation } from "effect";
import { MODEL_PROVIDER } from "../agents/model-provider.js";
import { countedNumber } from "../counted-number.js";
import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "../lenient-read.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const PROVIDER_KEY_PROVIDER = MODEL_PROVIDER;

export type ProviderKeyProvider =
  (typeof PROVIDER_KEY_PROVIDER)[keyof typeof PROVIDER_KEY_PROVIDER];

export const PROVIDER_KEY_KIND = {
  API_KEY: "api_key",
  CLAUDE_SETUP_TOKEN: "claude_setup_token",
  CHATGPT_OAUTH: "chatgpt_oauth",
  GEMINI_PLAN: "gemini_plan",
} as const;

export type ProviderKeyKind = (typeof PROVIDER_KEY_KIND)[keyof typeof PROVIDER_KEY_KIND];

export const PROVIDER_KEY_SCOPE = {
  ACCOUNT: "account",
  WORKSPACE: "workspace",
} as const;

export const providerKeyScopeSchema = EffectSchema.Literals(Object.values(PROVIDER_KEY_SCOPE));

export const PROVIDER_KEY_STATUS = {
  VERIFIED: "verified",
  INVALID: "invalid",
  QUOTA_EXCEEDED: "quota_exceeded",
  UNREADABLE: "unreadable",
  UNVERIFIED: "unverified",
  LIMIT_REACHED: "limit_reached",
  INELIGIBLE: "ineligible",
} as const;

export type ProviderKeyStatus = (typeof PROVIDER_KEY_STATUS)[keyof typeof PROVIDER_KEY_STATUS];

export const PLAN_STOP_AT = {
  MIN_PERCENT: 1,
  MAX_PERCENT: 100,
  SUGGESTED_PERCENT: 80,
} as const;

export const PROVIDER_KEY_REJECTION = {
  INVALID: "invalid",
  WRONG_PROVIDER: "wrong_provider",
  UNREACHABLE: "unreachable",
  TOO_MANY_TRIES: "too_many_tries",
  NEEDS_BILLING: "needs_billing",
  OUT_OF_CREDIT: "out_of_credit",
  UNRESTRICTED_KEY: "unrestricted_key",
  LEAKED_KEY: "leaked_key",
  NEEDS_VERIFICATION: "needs_verification",
} as const;

export type ProviderKeyRejection =
  (typeof PROVIDER_KEY_REJECTION)[keyof typeof PROVIDER_KEY_REJECTION];

const SUBSCRIPTION_ID_MAX_CHARS = 64;

export const SUBSCRIPTION_LABEL_MAX_CHARS = 60;

const SUBSCRIPTION_ORDER_MAX = 50;

export const PROVIDER_KEY_BOUNDS = {
  MIN_KEY_CHARS: 20,
  MAX_KEY_CHARS: 512,
} as const;

export const GATEWAY_BASE_URL_MAX_CHARS = 2048;

export const GATEWAY_TOKEN_MIN_CHARS = 1;

export const PROVIDER_KEY_QUERY = {
  PROVIDER: "provider",
  KIND: "kind",
  SUBSCRIPTION_ID: "subscriptionId",
  WORKSPACE_ID: "workspaceId",
  SCOPE: "scope",
} as const;

const keysWorkspaceField = { workspaceId: EffectSchema.optionalKey(workspaceIdSchema) };

export const providerKeysRequestSchema = EffectSchema.Struct(keysWorkspaceField);

const providerSchema = EffectSchema.Literals(Object.values(PROVIDER_KEY_PROVIDER));

export const providerKeyKindSchema = EffectSchema.Literals(Object.values(PROVIDER_KEY_KIND));

export const subscriptionIdSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(SUBSCRIPTION_ID_MAX_CHARS),
);

const providerKeySummarySchema = EffectSchema.Struct({
  provider: itemKind(providerSchema),
  hint: EffectSchema.String,
  addedAt: countedNumber,
  status: literalsReadingUnknown(
    Object.values(PROVIDER_KEY_STATUS),
    PROVIDER_KEY_STATUS.UNVERIFIED,
  ),
  statusAt: countedNumber,
  limitResetsAt: EffectSchema.optionalKey(countedNumber),
  id: EffectSchema.optionalKey(EffectSchema.String),
  position: EffectSchema.optionalKey(countedNumber),
  label: EffectSchema.optionalKey(EffectSchema.String),
  baseUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type ProviderKeySummary = typeof providerKeySummarySchema.Type;

const planUsageSchema = EffectSchema.Struct({
  usedPercent: countedNumber,
  windowMins: EffectSchema.optionalKey(countedNumber),
  model: EffectSchema.optionalKey(EffectSchema.String),
  resetsAt: EffectSchema.optionalKey(countedNumber),
});

export type PlanUsage = typeof planUsageSchema.Type;

const subscriptionKeySummarySchema = EffectSchema.Struct({
  ...providerKeySummarySchema.fields,
  kind: itemKind(providerKeyKindSchema),
  id: EffectSchema.String,
  position: countedNumber,
  label: EffectSchema.optionalKey(EffectSchema.String),
  email: EffectSchema.optionalKey(EffectSchema.String),
  forAgents: EffectSchema.optionalKey(EffectSchema.Boolean),
  stopAtPercent: EffectSchema.optionalKey(countedNumber),
  usage: EffectSchema.optionalKey(planUsageSchema),
  usageWindows: EffectSchema.optionalKey(EffectSchema.Array(planUsageSchema)),
  usageHeardAt: EffectSchema.optionalKey(countedNumber),
  resetCredits: EffectSchema.optionalKey(countedNumber),
  resetCreditExpiries: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.NullOr(countedNumber)),
  ),
});

export const RESET_CREDIT_OUTCOME = {
  RESET: "reset",
  NOTHING_TO_RESET: "nothingToReset",
  NO_CREDIT: "noCredit",
  ALREADY_REDEEMED: "alreadyRedeemed",
} as const;

export type ResetCreditOutcome = (typeof RESET_CREDIT_OUTCOME)[keyof typeof RESET_CREDIT_OUTCOME];

export type SubscriptionKeySummary = typeof subscriptionKeySummarySchema.Type;

const connectionWorkspaceSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.String,
  workspaceName: EffectSchema.String,
});

const availableConnectionSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  provider: itemKind(providerSchema),
  kind: itemKind(providerKeyKindSchema),
  addedAt: countedNumber,
  label: EffectSchema.optionalKey(EffectSchema.String),
  email: EffectSchema.optionalKey(EffectSchema.String),
  hint: EffectSchema.String,
  baseUrl: EffectSchema.optionalKey(EffectSchema.String),
  sources: EffectSchema.NonEmptyArray(connectionWorkspaceSchema),
});

export type AvailableConnection = typeof availableConnectionSchema.Type;

const otherWorkspaceProvidersSchema = EffectSchema.Struct({
  ...connectionWorkspaceSchema.fields,
  providers: arrayReadingKnown(itemKind(providerSchema)),
});

export type OtherWorkspaceProviders = typeof otherWorkspaceProvidersSchema.Type;

export const providerKeysAnswerSchema = EffectSchema.Struct({
  keys: arrayReadingKnown(providerKeySummarySchema),
  workspaceKeys: EffectSchema.optionalKey(arrayReadingKnown(providerKeySummarySchema)),
  subscriptions: EffectSchema.optionalKey(arrayReadingKnown(subscriptionKeySummarySchema)),
  connectedFromSource: EffectSchema.optionalKey(arrayReadingKnown(itemKind(providerSchema))),
  availableConnections: EffectSchema.optionalKey(arrayReadingKnown(availableConnectionSchema)),
  otherWorkspaces: EffectSchema.optionalKey(EffectSchema.Array(otherWorkspaceProvidersSchema)),
  rejected: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(PROVIDER_KEY_REJECTION), PROVIDER_KEY_REJECTION.INVALID),
  ),
  revocationUnconfirmed: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  resetCredit: optionalReadingUnknown(EffectSchema.Literals(Object.values(RESET_CREDIT_OUTCOME))),
});

export type ProviderKeysAnswer = typeof providerKeysAnswerSchema.Type;

export const providerKeysCopyRequestSchema = EffectSchema.Struct({
  sourceWorkspaceId: workspaceIdSchema,
  sourceCredentialId: EffectSchema.optionalKey(subscriptionIdSchema),
  providers: EffectSchema.Array(providerSchema).check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(Object.values(PROVIDER_KEY_PROVIDER).length),
  ),
  workspaceId: workspaceIdSchema,
});

export type PastedKeyKind =
  | typeof PROVIDER_KEY_KIND.API_KEY
  | typeof PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN;

export const KEY_PREFIX = {
  CLAUDE_SETUP_TOKEN: "sk-ant-oat",
  ANTHROPIC_API: "sk-ant-",
  OPENAI_API: "sk-",
  CURSOR_API: "grok_",
  CURSOR_API_LEGACY: "crsr_",
  GOOGLE_API: "AIza",
} as const;

const TOKEN_CHAR = /[A-Za-z0-9_-]/u;

const TOKEN_LINE = /^[A-Za-z0-9_-]+$/u;

const TOKEN_ONLY_PASTE = /^sk-ant-oat[A-Za-z0-9_-]*(?:\s+[A-Za-z0-9_-]+)*$/u;

const CLAUDE_SETUP_TOKEN_HEAD = /^sk-ant-oat[A-Za-z0-9_-]*/u;

function stripTerminalEscapes(text: string): string {
  let out = "";

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);

    if (code === 0x1b) {
      const next = text.charCodeAt(i + 1);

      if (next === 0x5b) {
        i += 2;

        while (i < text.length && text.charCodeAt(i) >= 0x20 && text.charCodeAt(i) <= 0x3f) {
          i += 1;
        }

        if (i < text.length && (text.charCodeAt(i) < 0x40 || text.charCodeAt(i) > 0x7e)) {
          i -= 1;
        }
      } else if (next === 0x5d) {
        i += 2;

        while (i < text.length) {
          const osc = text.charCodeAt(i);

          if (osc === 0x07) break;

          if (osc === 0x1b && text.charCodeAt(i + 1) === 0x5c) {
            i += 1;
            break;
          }

          i += 1;
        }
      } else if (next >= 0x40 && next <= 0x5f) {
        i += 1;
      }

      continue;
    }

    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      out += text[i];
    }
  }

  return out;
}

function extractClaudeSetupToken(cleaned: string): string | undefined {
  if (!cleaned.includes(KEY_PREFIX.CLAUDE_SETUP_TOKEN)) return undefined;

  const trimmedAll = cleaned.trim();

  if (TOKEN_ONLY_PASTE.test(trimmedAll)) return trimmedAll.replace(/\s+/gu, "");

  const lines = cleaned.split(/\r?\n/u);
  let best: string | undefined;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? "";
    let from = 0;

    while (from < line.length) {
      const start = line.indexOf(KEY_PREFIX.CLAUDE_SETUP_TOKEN, from);

      if (start === -1) break;
      from = start + KEY_PREFIX.CLAUDE_SETUP_TOKEN.length;

      if (start > 0 && TOKEN_CHAR.test(line[start - 1] ?? "")) continue;

      const head = CLAUDE_SETUP_TOKEN_HEAD.exec(line.slice(start))?.[0];

      if (head === undefined) continue;

      let candidate = head;

      if (line.slice(start + head.length).trim() === "") {
        for (let nextIndex = lineIndex + 1; nextIndex < lines.length; nextIndex += 1) {
          const trimmed = (lines[nextIndex] ?? "").trim();

          if (trimmed === "" || !TOKEN_LINE.test(trimmed)) break;
          candidate += trimmed;
        }
      }

      if (candidate.length >= PROVIDER_KEY_BOUNDS.MIN_KEY_CHARS) return candidate;

      if (best === undefined || candidate.length > best.length) best = candidate;
    }
  }

  return best;
}

export function normalizePastedSecret(pasted: string): string {
  const cleaned = stripTerminalEscapes(pasted);
  const setupToken = extractClaudeSetupToken(cleaned);

  if (setupToken !== undefined) return setupToken;

  return cleaned.replace(/\s/gu, "");
}

const providerKeySaveFields = {
  provider: providerSchema,
  kind: EffectSchema.optionalKey(providerKeyKindSchema),
  scope: EffectSchema.optionalKey(providerKeyScopeSchema),
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
  baseUrl: EffectSchema.optionalKey(
    EffectSchema.NullOr(
      EffectSchema.String.check(EffectSchema.isMaxLength(GATEWAY_BASE_URL_MAX_CHARS)),
    ),
  ),
};

const checkedKey = EffectSchema.String.check(
  EffectSchema.isMinLength(GATEWAY_TOKEN_MIN_CHARS),
  EffectSchema.isMaxLength(PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS),
);

function keyNormalized<Save extends { readonly kind?: ProviderKeyKind; readonly key: string }>(
  input: Save,
): Save {
  return {
    ...input,
    key:
      input.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN
        ? normalizePastedSecret(input.key)
        : input.key.replace(/\s/gu, ""),
  };
}

const homeSaveFields = { ...keysWorkspaceField, ...providerKeySaveFields };

export const providerKeySaveRequestSchema = EffectSchema.Struct({
  ...homeSaveFields,
  key: EffectSchema.String,
}).pipe(
  EffectSchema.decodeTo(
    EffectSchema.Struct({ ...homeSaveFields, key: checkedKey }),
    SchemaTransformation.transform({ decode: keyNormalized, encode: (value) => value }),
  ),
);

const workspaceSaveFields = { workspaceId: workspaceIdSchema, ...providerKeySaveFields };

export const providerKeySaveInWorkspaceSchema = EffectSchema.Struct({
  ...workspaceSaveFields,
  key: EffectSchema.String,
}).pipe(
  EffectSchema.decodeTo(
    EffectSchema.Struct({ ...workspaceSaveFields, key: checkedKey }),
    SchemaTransformation.transform({ decode: keyNormalized, encode: (value) => value }),
  ),
);

const subscriptionKindSchema = EffectSchema.Literals([
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  PROVIDER_KEY_KIND.GEMINI_PLAN,
]);

const subscriptionLabelSchema = EffectSchema.NullOr(
  EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(SUBSCRIPTION_LABEL_MAX_CHARS),
  ),
);

export const providerKeyResetCreditRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  subscriptionId: subscriptionIdSchema,
  idempotencyKey: wireUuidSchema,
});

export const planUsageRefreshRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  subscriptionId: subscriptionIdSchema,
});

export const subscriptionStopAtRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  subscriptionId: subscriptionIdSchema,
  stopAtPercent: EffectSchema.NullOr(
    EffectSchema.Int.check(
      EffectSchema.isBetween({
        minimum: PLAN_STOP_AT.MIN_PERCENT,
        maximum: PLAN_STOP_AT.MAX_PERCENT,
      }),
    ),
  ),
});

export const subscriptionLabelRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  provider: providerSchema,
  kind: providerKeyKindSchema,
  subscriptionId: subscriptionIdSchema,
  label: subscriptionLabelSchema,
});

export const subscriptionOrderRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  provider: providerSchema,
  kind: providerKeyKindSchema,
  subscriptionIds: EffectSchema.Array(subscriptionIdSchema).check(
    EffectSchema.isMaxLength(SUBSCRIPTION_ORDER_MAX),
  ),
});

export const providerKeyForAgentsRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  provider: providerSchema,
  kind: subscriptionKindSchema,
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
  forAgents: EffectSchema.Boolean,
});

export const CHATGPT_DEVICE_LOGIN = {
  PENDING: "pending",
  CONNECTED: "connected",
  EXPIRED: "expired",
  REFUSED: "refused",
  CANCELED: "canceled",
} as const;

export type ChatGptDeviceLoginOutcome =
  (typeof CHATGPT_DEVICE_LOGIN)[keyof typeof CHATGPT_DEVICE_LOGIN];

export type ChatGptDeviceSettled =
  | typeof CHATGPT_DEVICE_LOGIN.CONNECTED
  | typeof CHATGPT_DEVICE_LOGIN.EXPIRED
  | typeof CHATGPT_DEVICE_LOGIN.REFUSED;

const CHATGPT_DEVICE_LOGIN_ID_MAX_CHARS = 64;

export const chatGptDeviceStartAnswerSchema = EffectSchema.Struct({
  loginId: EffectSchema.String,
  userCode: EffectSchema.String,
  verificationUrl: EffectSchema.String,
  intervalSeconds: countedNumber,
  expiresAt: countedNumber,
});

export type ChatGptDeviceStartAnswer = typeof chatGptDeviceStartAnswerSchema.Type;

export const chatGptDeviceStartRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export const chatGptDeviceLoginRequestSchema = EffectSchema.Struct({
  loginId: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(CHATGPT_DEVICE_LOGIN_ID_MAX_CHARS),
  ),
});

export const chatGptDevicePollAnswerSchema = EffectSchema.Struct({
  outcome: literalsReadingUnknown(
    Object.values(CHATGPT_DEVICE_LOGIN),
    CHATGPT_DEVICE_LOGIN.REFUSED,
  ),
  message: EffectSchema.optionalKey(EffectSchema.String),
  keys: EffectSchema.optionalKey(providerKeysAnswerSchema),
});

export type ChatGptDevicePollAnswer = typeof chatGptDevicePollAnswerSchema.Type;

export const CLAUDE_LOGIN = {
  CONNECTED: "connected",
  EXPIRED: "expired",
  REFUSED: "refused",
  UNREACHABLE: "unreachable",
} as const;

export type ClaudeLoginOutcome = (typeof CLAUDE_LOGIN)[keyof typeof CLAUDE_LOGIN];

const CLAUDE_LOGIN_MAX_CHARS = 4096;

export const claudeLoginStartRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
});

export type ClaudeLoginStartRequest = typeof claudeLoginStartRequestSchema.Type;

export const claudeLoginStartAnswerSchema = EffectSchema.Struct({
  authorizeUrl: EffectSchema.String,
  challengeToken: EffectSchema.String,
});

const claudeLoginTextSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(CLAUDE_LOGIN_MAX_CHARS),
);

export const claudeLoginFinishRequestSchema = EffectSchema.Struct({
  challengeToken: claudeLoginTextSchema,
  code: claudeLoginTextSchema,
});

export const claudeLoginFinishAnswerSchema = EffectSchema.Struct({
  outcome: literalsReadingUnknown(Object.values(CLAUDE_LOGIN), CLAUDE_LOGIN.REFUSED),
  keys: EffectSchema.optionalKey(providerKeysAnswerSchema),
});

export const GEMINI_PLAN_LOGIN = {
  STARTING: "starting",
  AWAITING_CODE: "awaiting_code",
  SIGNING_IN: "signing_in",
  CONNECTED: "connected",
  EXPIRED: "expired",
  REFUSED: "refused",
  CANCELED: "canceled",
} as const;

export type GeminiPlanLoginOutcome = (typeof GEMINI_PLAN_LOGIN)[keyof typeof GEMINI_PLAN_LOGIN];

export type GeminiPlanLoginSettled =
  | typeof GEMINI_PLAN_LOGIN.CONNECTED
  | typeof GEMINI_PLAN_LOGIN.EXPIRED
  | typeof GEMINI_PLAN_LOGIN.REFUSED;

const GEMINI_PLAN_LOGIN_ID_MAX_CHARS = 64;

const GEMINI_PLAN_CODE_MAX_CHARS = 4096;

export const geminiPlanLoginStartAnswerSchema = EffectSchema.Struct({
  loginId: EffectSchema.String,
  intervalSeconds: countedNumber,
  expiresAt: countedNumber,
  loginUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type GeminiPlanLoginStartAnswer = typeof geminiPlanLoginStartAnswerSchema.Type;

export const geminiPlanLoginStartRequestSchema = EffectSchema.Struct({
  ...keysWorkspaceField,
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
});

export type GeminiPlanLoginStartRequest = typeof geminiPlanLoginStartRequestSchema.Type;

export const geminiPlanLoginRequestSchema = EffectSchema.Struct({
  loginId: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(GEMINI_PLAN_LOGIN_ID_MAX_CHARS),
  ),
});

export const geminiPlanLoginCodeRequestSchema = EffectSchema.Struct({
  ...geminiPlanLoginRequestSchema.fields,
  code: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(GEMINI_PLAN_CODE_MAX_CHARS),
  ),
});

export const geminiPlanLoginPollAnswerSchema = EffectSchema.Struct({
  outcome: literalsReadingUnknown(Object.values(GEMINI_PLAN_LOGIN), GEMINI_PLAN_LOGIN.REFUSED),
  loginUrl: EffectSchema.optionalKey(EffectSchema.String),
  message: EffectSchema.optionalKey(EffectSchema.String),
  keys: EffectSchema.optionalKey(providerKeysAnswerSchema),
});

export type GeminiPlanLoginPollAnswer = typeof geminiPlanLoginPollAnswerSchema.Type;
