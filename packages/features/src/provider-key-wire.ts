import {
  CHATGPT_DEVICE_LOGIN,
  type ChatGptDeviceLoginOutcome,
  GATEWAY_TOKEN_MIN_CHARS,
  GEMINI_PLAN_LOGIN,
  type GeminiPlanLoginOutcome,
  KEY_PREFIX,
  normalizePastedSecret,
  type PastedKeyKind,
  PROVIDER_KEY_BOUNDS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
  type ProviderKeyStatus,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
} from "@repo/wire/account";
import { MODEL_API_PROVIDERS } from "@repo/wire/agents";
import { Schema as EffectSchema, Option, Predicate, SchemaTransformation } from "effect";

export {
  type AvailableConnection,
  CHATGPT_DEVICE_LOGIN,
  type ChatGptDeviceLoginOutcome,
  type ChatGptDevicePollAnswer,
  type ChatGptDeviceSettled,
  type ChatGptDeviceStartAnswer,
  chatGptDeviceLoginRequestSchema,
  chatGptDevicePollAnswerSchema,
  chatGptDeviceStartAnswerSchema,
  chatGptDeviceStartRequestSchema,
  GATEWAY_BASE_URL_MAX_CHARS,
  GEMINI_PLAN_LOGIN,
  type GeminiPlanLoginOutcome,
  type GeminiPlanLoginPollAnswer,
  type GeminiPlanLoginSettled,
  type GeminiPlanLoginStartAnswer,
  type GeminiPlanLoginStartRequest,
  geminiPlanLoginCodeRequestSchema,
  geminiPlanLoginRequestSchema,
  geminiPlanLoginStartRequestSchema,
  normalizePastedSecret,
  type OtherWorkspaceProviders,
  type PastedKeyKind,
  PLAN_STOP_AT,
  type PlanUsage,
  PROVIDER_KEY_BOUNDS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_QUERY,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_SCOPE,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
  type ProviderKeyRejection,
  type ProviderKeyStatus,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  planUsageRefreshRequestSchema,
  providerKeyForAgentsRequestSchema,
  providerKeyKindSchema,
  providerKeyResetCreditRequestSchema,
  providerKeySaveInWorkspaceSchema,
  providerKeySaveRequestSchema,
  providerKeyScopeSchema,
  providerKeysAnswerSchema,
  providerKeysCopyRequestSchema,
  RESET_CREDIT_OUTCOME,
  type ResetCreditOutcome,
  SUBSCRIPTION_LABEL_MAX_CHARS,
  type SubscriptionKeySummary,
  subscriptionIdSchema,
  subscriptionLabelRequestSchema,
  subscriptionOrderRequestSchema,
  subscriptionStopAtRequestSchema,
} from "@repo/wire/account";

export {
  MODEL_API_PROVIDERS,
  type ModelApiProvider,
} from "@repo/wire/agents";

const PLAN_USAGE_READ_KINDS = [
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  PROVIDER_KEY_KIND.GEMINI_PLAN,
] as const;

export function readsPlanUsage(kind: string): boolean {
  return PLAN_USAGE_READ_KINDS.some((read) => read === kind);
}

export const PLAN_STOP_AT_KINDS = [
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  PROVIDER_KEY_KIND.CHATGPT_OAUTH,
] as const;

export function stopsAtUsage(kind: string): boolean {
  return PLAN_STOP_AT_KINDS.some((stops) => stops === kind);
}

export const SUBSCRIPTION_KIND_PROVIDER = {
  [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN]: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  [PROVIDER_KEY_KIND.CHATGPT_OAUTH]: PROVIDER_KEY_PROVIDER.OPENAI,
  [PROVIDER_KEY_KIND.GEMINI_PLAN]: PROVIDER_KEY_PROVIDER.GOOGLE,
} as const satisfies Record<
  Exclude<ProviderKeyKind, typeof PROVIDER_KEY_KIND.API_KEY>,
  ProviderKeyProvider
>;

interface PlanWindowReading {
  readonly usedPercent: number;
  readonly windowMins?: number | undefined;
  readonly model?: string | undefined;
  readonly resetsAt?: number | undefined;
}

export interface WrittenPlanStatus {
  readonly status: ProviderKeyStatus;
  readonly statusAt?: Date | number | undefined;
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

const MINUTE_MILLIS = 60_000;

function everyWindowOpenedSinceLimit(plan: WrittenPlanStatus, named: number): boolean {
  const limitedAt = millisOf(plan.statusAt);
  const windows = plan.usageWindows ?? [];

  if (limitedAt === undefined) return false;

  return (
    windows.some(({ resetsAt }) => resetsAt !== undefined && resetsAt > named) &&
    windows.every(
      ({ resetsAt, windowMins }) =>
        resetsAt !== undefined &&
        windowMins !== undefined &&
        resetsAt - windowMins * MINUTE_MILLIS > limitedAt,
    )
  );
}

export function namedLimitResetsAt(plan: WrittenPlanStatus, now: number): number | undefined {
  if (plan.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED) return undefined;
  const named = millisOf(plan.limitResetsAt);

  return named !== undefined && named > now && !everyWindowOpenedSinceLimit(plan, named)
    ? named
    : undefined;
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

export function takesGatewayBaseUrl(provider: ProviderKeyProvider, kind: ProviderKeyKind): boolean {
  return (
    kind === PROVIDER_KEY_KIND.API_KEY &&
    MODEL_API_PROVIDERS.some((gatewayProvider) => gatewayProvider === provider)
  );
}

export function hasConnectedProvider(
  answer: ProviderKeysAnswer,
  provider?: ProviderKeyProvider,
): boolean {
  const connected = (row: ProviderKeySummary) =>
    (provider === undefined || provider === row.provider) &&
    CONNECTED_PROVIDER_KEY_STATUSES.includes(row.status);

  return answer.keys.some(connected) || answer.subscriptions?.some(connected) === true;
}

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

export interface DetectedPastedKey {
  readonly provider: ProviderKeyProvider;
  readonly kind: PastedKeyKind;
}

export type PastedKeyCheck =
  | { readonly ok: true; readonly key: string }
  | {
      readonly ok: false;
      readonly reason: PastedKeyRejection;
      readonly detected?: DetectedPastedKey | undefined;
    };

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
  [GEMINI_PLAN_LOGIN.REFUSED]: "Gemini couldn't sign in.",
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

export const GEMINI_PLAN_REFUSAL = {
  CODE_REJECTED: "code_rejected",
  CODE_MISSING: "code_missing",
  CODE_UNSENT: "code_unsent",
  EXCHANGE_FAILED: "exchange_failed",
  GOOGLE_UNREACHABLE: "google_unreachable",
  CREDENTIALS_UNSAVED: "credentials_unsaved",
  LOGIN_FILE_MISSING: "login_file_missing",
  TIMED_OUT: "timed_out",
  SANDBOX_FAILED: "sandbox_failed",
  OUTPUT_UNREAD: "output_unread",
  UNRECOGNIZED: "unrecognized",
} as const;

export type GeminiPlanRefusal = (typeof GEMINI_PLAN_REFUSAL)[keyof typeof GEMINI_PLAN_REFUSAL];

const GEMINI_PLAN_REFUSAL_MESSAGE: Partial<Record<GeminiPlanRefusal, string>> = {
  [GEMINI_PLAN_REFUSAL.CODE_REJECTED]: "Invalid or expired code.",
  [GEMINI_PLAN_REFUSAL.GOOGLE_UNREACHABLE]: "Couldn't reach Google.",
};

export function geminiPlanRefusalMessage(reason: GeminiPlanRefusal | undefined): string {
  const named = reason === undefined ? undefined : GEMINI_PLAN_REFUSAL_MESSAGE[reason];

  return named ?? GEMINI_PLAN_LOGIN_FAILURE_MESSAGE[GEMINI_PLAN_LOGIN.REFUSED];
}

export const PLAN_NAME = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: "Claude plan",
  [PROVIDER_KEY_PROVIDER.OPENAI]: "Codex plan",
  [PROVIDER_KEY_PROVIDER.CURSOR]: "Grok Build plan",
  [PROVIDER_KEY_PROVIDER.GOOGLE]: "Google AI plan",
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
