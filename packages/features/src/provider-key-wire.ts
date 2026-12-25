import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "@repo/wire";
import { Schema as EffectSchema, Option, Predicate, SchemaTransformation } from "effect";
import { MODEL_PROVIDER, type OfferedProvider } from "./models-wire.js";
import { countedNumber, wireUuidSchema } from "./service-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const PROVIDER_KEY_PROVIDER = MODEL_PROVIDER;

export type ProviderKeyProvider =
  (typeof PROVIDER_KEY_PROVIDER)[keyof typeof PROVIDER_KEY_PROVIDER];

export const MODEL_API_PROVIDERS = [
  PROVIDER_KEY_PROVIDER.ANTHROPIC,
  PROVIDER_KEY_PROVIDER.OPENAI,
] as const;

export type ModelApiProvider = (typeof MODEL_API_PROVIDERS)[number];

export const modelApiProviderSchema = EffectSchema.Literals(MODEL_API_PROVIDERS);

export const PROVIDER_KEY_KIND = {
  API_KEY: "api_key",
  CLAUDE_SETUP_TOKEN: "claude_setup_token",
  CHATGPT_OAUTH: "chatgpt_oauth",
  GEMINI_PLAN: "gemini_plan",
} as const;

export type ProviderKeyKind = (typeof PROVIDER_KEY_KIND)[keyof typeof PROVIDER_KEY_KIND];

export const PLAN_USAGE_READ_KINDS = [
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  PROVIDER_KEY_KIND.CHATGPT_OAUTH,
] as const;

export function readsPlanUsage(kind: string): boolean {
  return PLAN_USAGE_READ_KINDS.some((read) => read === kind);
}

export const SUBSCRIPTION_KIND_PROVIDER = {
  [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN]: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  [PROVIDER_KEY_KIND.CHATGPT_OAUTH]: PROVIDER_KEY_PROVIDER.OPENAI,
  [PROVIDER_KEY_KIND.GEMINI_PLAN]: PROVIDER_KEY_PROVIDER.GOOGLE,
} as const satisfies Record<
  Exclude<ProviderKeyKind, typeof PROVIDER_KEY_KIND.API_KEY>,
  ProviderKeyProvider
>;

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

interface PlanWindowReading {
  readonly usedPercent: number;
  readonly model?: string | undefined;
  readonly resetsAt?: number | undefined;
}

export interface WrittenPlanStatus {
  readonly status: ProviderKeyStatus;
  readonly limitResetsAt?: Date | number | null | undefined;
  readonly usageWindows?: readonly PlanWindowReading[] | null | undefined;
}

const WINDOW_FULL_PERCENT = 100;

export const CONNECTED_PROVIDER_KEY_STATUSES: readonly ProviderKeyStatus[] = [
  PROVIDER_KEY_STATUS.VERIFIED,
  PROVIDER_KEY_STATUS.UNVERIFIED,
  PROVIDER_KEY_STATUS.LIMIT_REACHED,
];

const LIMITABLE = new Set(CONNECTED_PROVIDER_KEY_STATUSES);

function millisOf(at: Date | number | null | undefined): number | undefined {
  if (at === null || at === undefined) return undefined;

  return Predicate.isNumber(at) ? at : at.getTime();
}

export function namedLimitResetsAt(plan: WrittenPlanStatus, now: number): number | undefined {
  if (plan.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED) return undefined;
  const named = millisOf(plan.limitResetsAt);

  return named !== undefined && named > now ? named : undefined;
}

function limitedUntil(plan: WrittenPlanStatus, now: number): number | undefined {
  const ends = (plan.usageWindows ?? []).flatMap((window) =>
    window.model === undefined &&
    window.usedPercent >= WINDOW_FULL_PERCENT &&
    window.resetsAt !== undefined
      ? [window.resetsAt]
      : [],
  );

  const named = namedLimitResetsAt(plan, now);

  if (named !== undefined) ends.push(named);

  const until = Math.max(...ends);

  return until > now ? until : undefined;
}

export function planStanding(plan: WrittenPlanStatus, now: number): ProviderKeyStatus {
  if (!LIMITABLE.has(plan.status)) return plan.status;

  if (limitedUntil(plan, now) !== undefined) return PROVIDER_KEY_STATUS.LIMIT_REACHED;

  return plan.status === PROVIDER_KEY_STATUS.LIMIT_REACHED
    ? PROVIDER_KEY_STATUS.VERIFIED
    : plan.status;
}

export function planLimitResetsAt(plan: WrittenPlanStatus, now: number): number | undefined {
  return LIMITABLE.has(plan.status) ? limitedUntil(plan, now) : undefined;
}

export const PLAN_STOP_AT = {
  MIN_PERCENT: 1,
  MAX_PERCENT: 100,
  SUGGESTED_PERCENT: 80,
} as const;

export interface StoppablePlan extends WrittenPlanStatus {
  readonly stopAtPercent?: number | null | undefined;
}

function cappedWindows(plan: StoppablePlan, now: number): readonly PlanWindowReading[] {
  const stopAt = plan.stopAtPercent;

  if (stopAt === null || stopAt === undefined || !LIMITABLE.has(plan.status)) return [];

  return (plan.usageWindows ?? []).filter(
    (window) =>
      window.model === undefined &&
      window.usedPercent >= stopAt &&
      (window.resetsAt === undefined || window.resetsAt > now),
  );
}

export function planStopped(plan: StoppablePlan, now: number): boolean {
  return cappedWindows(plan, now).length > 0;
}

export function planStoppedUntil(plan: StoppablePlan, now: number): number | undefined {
  const ends = cappedWindows(plan, now).map((window) => window.resetsAt);

  if (ends.length === 0 || ends.includes(undefined)) return undefined;

  return Math.max(...ends.filter((at) => at !== undefined));
}

export function planRoomResetsAt(plan: StoppablePlan, now: number): number | undefined {
  const stoppedUntil = planStoppedUntil(plan, now);

  if (stoppedUntil === undefined && planStopped(plan, now)) return undefined;
  const ends = [planLimitResetsAt(plan, now), stoppedUntil].filter((at) => at !== undefined);

  return ends.length === 0 ? undefined : Math.max(...ends);
}

export const FAST_ACCESS = {
  ENABLED: "enabled",
  NOT_ENABLED: "not_enabled",
} as const;

export type FastAccess = (typeof FAST_ACCESS)[keyof typeof FAST_ACCESS];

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

const GATEWAY_TOKEN_MIN_CHARS = 1;

export function takesGatewayBaseUrl(provider: ProviderKeyProvider, kind: ProviderKeyKind): boolean {
  return (
    kind === PROVIDER_KEY_KIND.API_KEY &&
    MODEL_API_PROVIDERS.some((gatewayProvider) => gatewayProvider === provider)
  );
}

export const PROVIDER_KEY_QUERY = {
  PROVIDER: "provider",
  KIND: "kind",
  SUBSCRIPTION_ID: "subscriptionId",
  WORKSPACE_ID: "workspaceId",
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

export function savesOpenAiKey(keys: readonly ProviderKeySummary[]): boolean {
  const key = keys.find((one) => one.provider === PROVIDER_KEY_PROVIDER.OPENAI);

  return key !== undefined && key.status !== PROVIDER_KEY_STATUS.UNREADABLE;
}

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

export function hasConnectedProvider(
  answer: ProviderKeysAnswer,
  provider?: ProviderKeyProvider,
): boolean {
  const connected = (row: ProviderKeySummary) =>
    (provider === undefined || provider === row.provider) &&
    CONNECTED_PROVIDER_KEY_STATUSES.includes(row.status);

  return answer.keys.some(connected) || answer.subscriptions?.some(connected) === true;
}

export const providerKeysCopyRequestSchema = EffectSchema.Struct({
  sourceWorkspaceId: workspaceIdSchema,
  sourceCredentialId: EffectSchema.optionalKey(subscriptionIdSchema),
  providers: EffectSchema.Array(providerSchema).check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(Object.values(PROVIDER_KEY_PROVIDER).length),
  ),
  workspaceId: workspaceIdSchema,
});

export const CREDENTIAL_SAVE_KIND = {
  SETUP_TOKEN: "setup_token",
  API_KEY: "api_key",
  CHATGPT_DEVICE: "chatgpt_device",
  GEMINI_PLAN: "gemini_plan",
} as const;

export type CredentialSaveKind = (typeof CREDENTIAL_SAVE_KIND)[keyof typeof CREDENTIAL_SAVE_KIND];

export const KEY_REJECTION_STAGE = {
  CLIENT_FORMAT_CHECK: "client_format_check",
  SERVER: "server",
} as const;

export type KeyRejectionStage = (typeof KEY_REJECTION_STAGE)[keyof typeof KEY_REJECTION_STAGE];

export const PASTED_KEY_REJECTION = {
  TOO_SHORT: "too_short",
  TOO_LONG: "too_long",
  WRONG_KIND: "wrong_kind",
  CLIENT_FORMAT_CHECK: "client_format_check",
} as const;

export type PastedKeyRejection = (typeof PASTED_KEY_REJECTION)[keyof typeof PASTED_KEY_REJECTION];

export type PastedKeyKind =
  | typeof PROVIDER_KEY_KIND.API_KEY
  | typeof PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN;

export interface DetectedPastedKey {
  readonly provider: OfferedProvider;
  readonly kind: PastedKeyKind;
}

export type PastedKeyCheck =
  | { readonly ok: true; readonly key: string }
  | {
      readonly ok: false;
      readonly reason: PastedKeyRejection;
      readonly detected?: DetectedPastedKey | undefined;
    };

const KEY_PREFIX = {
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

function detectPastedKeyKind(key: string): DetectedPastedKey | undefined {
  if (key.startsWith(KEY_PREFIX.CLAUDE_SETUP_TOKEN)) {
    return {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    };
  }

  if (key.startsWith(KEY_PREFIX.ANTHROPIC_API)) {
    return {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };
  }

  if (key.startsWith(KEY_PREFIX.OPENAI_API)) {
    return {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };
  }

  if (key.startsWith(KEY_PREFIX.CURSOR_API) || key.startsWith(KEY_PREFIX.CURSOR_API_LEGACY)) {
    return {
      provider: PROVIDER_KEY_PROVIDER.CURSOR,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };
  }

  if (key.startsWith(KEY_PREFIX.GOOGLE_API)) {
    return {
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };
  }

  return undefined;
}

export function validatePastedKey(
  pasted: string,
  target: {
    readonly provider: ProviderKeyProvider;
    readonly kind: PastedKeyKind;
    readonly throughGateway?: boolean | undefined;
  },
): PastedKeyCheck {
  if (target.throughGateway === true) {
    const key = pasted.replace(/\s/gu, "");

    if (key.length < GATEWAY_TOKEN_MIN_CHARS) {
      return { ok: false, reason: PASTED_KEY_REJECTION.TOO_SHORT };
    }

    if (key.length > PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS) {
      return { ok: false, reason: PASTED_KEY_REJECTION.TOO_LONG };
    }

    return { ok: true, key };
  }

  const key = normalizePastedSecret(pasted);
  const detected = detectPastedKeyKind(key);

  if (
    detected !== undefined &&
    (detected.provider !== target.provider || detected.kind !== target.kind)
  ) {
    return { ok: false, reason: PASTED_KEY_REJECTION.WRONG_KIND, detected };
  }

  if (key.length < PROVIDER_KEY_BOUNDS.MIN_KEY_CHARS) {
    return { ok: false, reason: PASTED_KEY_REJECTION.TOO_SHORT };
  }

  if (key.length > PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS) {
    return { ok: false, reason: PASTED_KEY_REJECTION.TOO_LONG };
  }

  if (
    target.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN &&
    !key.startsWith(KEY_PREFIX.CLAUDE_SETUP_TOKEN)
  ) {
    return { ok: false, reason: PASTED_KEY_REJECTION.CLIENT_FORMAT_CHECK };
  }

  return { ok: true, key };
}

const pastedSecretSchema = (minChars: number) =>
  EffectSchema.String.pipe(
    EffectSchema.decodeTo(
      EffectSchema.String.check(
        EffectSchema.isMinLength(minChars),
        EffectSchema.isMaxLength(PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS),
      ),
      SchemaTransformation.transform({
        decode: (pasted) => normalizePastedSecret(pasted),
        encode: (key) => key,
      }),
    ),
  );

const pastedKeySchema = pastedSecretSchema(PROVIDER_KEY_BOUNDS.MIN_KEY_CHARS);

const readPastedKey = EffectSchema.decodeUnknownOption(pastedKeySchema);

export function pastedKeyFits(pasted: string): boolean {
  return Option.isSome(readPastedKey(pasted));
}

const HINT_PREFIX = /^(?:sk-(?:[a-z]+-)?|grok_|crsr_)/u;
const HINT_TAIL_CHARS = 4;

export function pastedKeyHint(revealed: string): string {
  const prefix = HINT_PREFIX.exec(revealed)?.[0] ?? "";

  return `${prefix}…${revealed.slice(-HINT_TAIL_CHARS)}`;
}

export function gatewayTokenHint(revealed: string): string {
  return revealed.length > HINT_TAIL_CHARS * 2 ? `…${revealed.slice(-HINT_TAIL_CHARS)}` : "…";
}

const providerKeySaveFields = {
  provider: providerSchema,
  kind: EffectSchema.optionalKey(providerKeyKindSchema),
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

export const CHATGPT_DEVICE_FAILURE_MESSAGE = {
  [CHATGPT_DEVICE_LOGIN.EXPIRED]:
    "The code expired before it was entered. Start again for a new one.",
  [CHATGPT_DEVICE_LOGIN.REFUSED]:
    "Codex did not connect this account. Start again to try once more.",
  [CHATGPT_DEVICE_LOGIN.CANCELED]: "This connection was canceled. Start again for a new code.",
} as const satisfies Record<
  Exclude<
    ChatGptDeviceLoginOutcome,
    typeof CHATGPT_DEVICE_LOGIN.PENDING | typeof CHATGPT_DEVICE_LOGIN.CONNECTED
  >,
  string
>;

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

export function geminiPlanLoginPending(
  outcome: GeminiPlanLoginOutcome,
): outcome is
  | typeof GEMINI_PLAN_LOGIN.STARTING
  | typeof GEMINI_PLAN_LOGIN.AWAITING_CODE
  | typeof GEMINI_PLAN_LOGIN.SIGNING_IN {
  return (
    outcome === GEMINI_PLAN_LOGIN.STARTING ||
    outcome === GEMINI_PLAN_LOGIN.AWAITING_CODE ||
    outcome === GEMINI_PLAN_LOGIN.SIGNING_IN
  );
}

export const GEMINI_PLAN_LOGIN_FAILURE_MESSAGE = {
  [GEMINI_PLAN_LOGIN.EXPIRED]: "The sign-in took too long and lapsed. Start again.",
  [GEMINI_PLAN_LOGIN.REFUSED]:
    "Gemini did not sign in with that code. Start again to try once more.",
  [GEMINI_PLAN_LOGIN.CANCELED]: "This sign-in was canceled. Start again.",
} as const satisfies Record<
  Exclude<
    GeminiPlanLoginOutcome,
    | typeof GEMINI_PLAN_LOGIN.STARTING
    | typeof GEMINI_PLAN_LOGIN.AWAITING_CODE
    | typeof GEMINI_PLAN_LOGIN.SIGNING_IN
    | typeof GEMINI_PLAN_LOGIN.CONNECTED
  >,
  string
>;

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

export const PLAN_NAME = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: "Claude plan",
  [PROVIDER_KEY_PROVIDER.OPENAI]: "Codex plan",
  [PROVIDER_KEY_PROVIDER.CURSOR]: "Cursor plan",
  [PROVIDER_KEY_PROVIDER.GOOGLE]: "Google AI plan",
  [PROVIDER_KEY_PROVIDER.XAI]: "Grok plan",
} as const satisfies Record<ProviderKeyProvider, string>;

export interface NamedPlan {
  readonly id: string;
  readonly label?: string | undefined;
  readonly email?: string | undefined;
  readonly addedAt: number;
}

export function planNamesOf(
  provider: ProviderKeyProvider,
  plans: readonly NamedPlan[],
): ReadonlyMap<string, string> {
  const planName = PLAN_NAME[provider];
  const added = plans.toSorted((a, b) => a.addedAt - b.addedAt);

  return new Map(
    added.map((plan, at) => [
      plan.id,
      plan.label ?? plan.email ?? (plans.length > 1 ? `${planName} ${at + 1}` : planName),
    ]),
  );
}

export const API_KEY_NAME = "API key";

export function apiKeyName(key: {
  readonly label?: string | null | undefined;
  readonly hint: string;
  readonly baseUrl?: string | null | undefined;
}): string {
  return key.label ?? endpointHost(key.baseUrl) ?? `${API_KEY_NAME} · ${key.hint}`;
}

function endpointHost(baseUrl: string | null | undefined): string | undefined {
  if (baseUrl === null || baseUrl === undefined || !URL.canParse(baseUrl)) return undefined;
  const { host } = new URL(baseUrl);

  return host === "" ? undefined : host;
}
