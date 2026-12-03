import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "@repo/wire";
import { Schema as EffectSchema, Option, Predicate, SchemaTransformation } from "effect";
import { MODEL_PROVIDER } from "./models-wire.js";
import { countedNumber, wireUuidSchema } from "./service-wire.js";

/**
 * provider-key-wire.ts -- the account's own Anthropic and OpenAI API keys, as the desktop saves, reads, and removes them.
 *
 * `/api/account/provider-keys` holds as many keys per provider as the
 * signed-in account saves. A key travels once, in the body of the `PUT` that saves
 * it, and never again: every answer names what the key is — its provider, a
 * hint of its first and last characters, when it was added, and how the
 * provider last answered it — and never the key itself. A save is checked
 * with the provider before it is kept, so a key the provider refuses is
 * answered as rejected and nothing is written. `DELETE` with the provider in
 * the query removes one, and `PATCH` turns a plan's default for the
 * account's coding agents on or off. Every answer carries the account's keys as they
 * then stand, so the page draws the service's word rather than its own guess.
 */

/** The providers an account may hold a key of its own for: the two we run coding agents on. */
export const PROVIDER_KEY_PROVIDER = MODEL_PROVIDER;

export type ProviderKeyProvider =
  (typeof PROVIDER_KEY_PROVIDER)[keyof typeof PROVIDER_KEY_PROVIDER];

/**
 * The providers whose API key buys model calls of its own beside the
 * account's agents: a pull request's chapters, a replay's summary, a voice
 * call. Cursor's key runs Cursor's agents and buys no such call.
 */
export const MODEL_API_PROVIDERS = [
  PROVIDER_KEY_PROVIDER.ANTHROPIC,
  PROVIDER_KEY_PROVIDER.OPENAI,
] as const;

export type ModelApiProvider = (typeof MODEL_API_PROVIDERS)[number];

export const modelApiProviderSchema = EffectSchema.Literals(MODEL_API_PROVIDERS);

/**
 * What a stored credential is: a provider's API key, which is billed by the
 * token, or a subscription credential, which runs on the plan the account
 * pays its provider for. Every kind is sealed, braked, and rewrapped alike.
 */
export const PROVIDER_KEY_KIND = {
  /** A provider API key, checked with the provider before it is kept. */
  API_KEY: "api_key",
  /** A Claude subscription's long-lived token, as `claude setup-token` prints it; Anthropic's alone. */
  CLAUDE_SETUP_TOKEN: "claude_setup_token",
  /**
   * A ChatGPT plan's renewable sign-in, as Codex's device-code login issues
   * it to the service for our hosted runtime; OpenAI's alone. The service
   * keeps it as the login connects, never as a pasted key.
   */
  CHATGPT_OAUTH: "chatgpt_oauth",
  /**
   * A Google AI plan's sign-in, as the files `agy`'s own login writes in a
   * sandbox of the account's: its OAuth token file and its auth state,
   * sealed whole; Google's alone. The service keeps them as the login
   * connects and hands them back to `agy` alone, never calling Google with
   * them and never refreshing them itself.
   */
  GEMINI_PLAN: "gemini_plan",
} as const;

export type ProviderKeyKind = (typeof PROVIDER_KEY_KIND)[keyof typeof PROVIDER_KEY_KIND];

/** The provider each subscription kind belongs to; an API key belongs to whichever provider it is saved for. */
export const SUBSCRIPTION_KIND_PROVIDER = {
  [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN]: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  [PROVIDER_KEY_KIND.CHATGPT_OAUTH]: PROVIDER_KEY_PROVIDER.OPENAI,
  [PROVIDER_KEY_KIND.GEMINI_PLAN]: PROVIDER_KEY_PROVIDER.GOOGLE,
} as const satisfies Record<
  Exclude<ProviderKeyKind, typeof PROVIDER_KEY_KIND.API_KEY>,
  ProviderKeyProvider
>;

/** How the provider last answered a stored key, or that the service can no longer read it. */
export const PROVIDER_KEY_STATUS = {
  /** The provider accepted the key at its last use or check. */
  VERIFIED: "verified",
  /** The provider refused the key: revoked, or never one of its keys. */
  INVALID: "invalid",
  /** The provider accepted the key but refused the work for its account's billing. */
  QUOTA_EXCEEDED: "quota_exceeded",
  /** The service cannot decrypt the key it holds, so it is used for nothing until it is replaced. */
  UNREADABLE: "unreadable",
  /** A subscription credential no provider has answered yet: it is kept unchecked, since we never call a provider on a plan itself. */
  UNVERIFIED: "unverified",
  /** A plan whose usage limit refused an agent's turn; it pays again once the limit resets, which `limitResetsAt` says where the provider said. */
  LIMIT_REACHED: "limit_reached",
  /** A ChatGPT account OpenAI answered is not eligible to run Codex on its plan. */
  INELIGIBLE: "ineligible",
} as const;

export type ProviderKeyStatus = (typeof PROVIDER_KEY_STATUS)[keyof typeof PROVIDER_KEY_STATUS];

/** One usage window of a plan as its provider last reported it, on every model or on the one it names. */
interface PlanWindowReading {
  readonly usedPercent: number;
  readonly model?: string | undefined;
  readonly resetsAt?: number | undefined;
}

/**
 * A plan's status as it was written, with the reset its reached limit named
 * and its usage as last read, as a row (a `Date`) or a summary (epoch
 * milliseconds) holds them.
 */
export interface WrittenPlanStatus {
  readonly status: ProviderKeyStatus;
  readonly statusAt?: Date | number | undefined;
  readonly limitResetsAt?: Date | number | null | undefined;
  readonly usageWindows?: readonly PlanWindowReading[] | null | undefined;
  readonly usageHeardAt?: Date | number | null | undefined;
}

/** The share of a usage window at which the provider refuses the plan's next turn. */
const WINDOW_FULL_PERCENT = 100;

/** The statuses a usage limit stands over: a credential the provider took, or no provider has answered yet. */
const LIMITABLE: ReadonlySet<ProviderKeyStatus> = new Set([
  PROVIDER_KEY_STATUS.VERIFIED,
  PROVIDER_KEY_STATUS.UNVERIFIED,
  PROVIDER_KEY_STATUS.LIMIT_REACHED,
]);

/** A moment in epoch milliseconds, or none. */
function millisOf(at: Date | number | null | undefined): number | undefined {
  if (at === null || at === undefined) return undefined;

  return Predicate.isNumber(at) ? at : at.getTime();
}

/**
 * Until when a plan is at its usage limit at `now`, in epoch milliseconds;
 * none where it has room. Its usage as last read decides: a window on
 * every model used up whose reset is still ahead, never one a single model
 * is counted in, which leaves the plan its other models. A limit a turn wrote stands beside it, to its
 * named reset, only until a reading heard after it says otherwise.
 * Note that a limit with no reset named never stands, because nothing would
 * lift it: the plan's next reading, or its next turn, finds it.
 */
function limitedUntil(plan: WrittenPlanStatus, now: number): number | undefined {
  const ends = (plan.usageWindows ?? []).flatMap((window) =>
    window.model === undefined &&
    window.usedPercent >= WINDOW_FULL_PERCENT &&
    window.resetsAt !== undefined
      ? [window.resetsAt]
      : [],
  );

  const heardAt = millisOf(plan.usageHeardAt);
  const writtenAt = millisOf(plan.statusAt);
  const readSince = heardAt !== undefined && writtenAt !== undefined && heardAt > writtenAt;
  const written = millisOf(plan.limitResetsAt);

  if (plan.status === PROVIDER_KEY_STATUS.LIMIT_REACHED && written !== undefined && !readSince) {
    ends.push(written);
  }

  const until = Math.max(...ends);

  return until > now ? until : undefined;
}

/**
 * Where a plan stands at `now`, the one rule payer choice, its harnesses,
 * the service's answer, and the label read alike: its written status, but
 * at its usage limit where `limitedUntil` says so, and verified where a
 * written limit no longer stands, because the provider that answered the
 * limit took the credential.
 */
export function planStanding(plan: WrittenPlanStatus, now: number): ProviderKeyStatus {
  if (!LIMITABLE.has(plan.status)) return plan.status;

  if (limitedUntil(plan, now) !== undefined) return PROVIDER_KEY_STATUS.LIMIT_REACHED;

  return plan.status === PROVIDER_KEY_STATUS.LIMIT_REACHED
    ? PROVIDER_KEY_STATUS.VERIFIED
    : plan.status;
}

/**
 * When a plan at its usage limit at `now` has room again, in epoch
 * milliseconds (`limitedUntil`): what a launch on the plan is refused until.
 */
export function planLimitResetsAt(plan: WrittenPlanStatus, now: number): number | undefined {
  return LIMITABLE.has(plan.status) ? limitedUntil(plan, now) : undefined;
}

/**
 * Whether the organization behind a stored Anthropic key may run Anthropic's
 * fast mode, a research preview it grants organization by organization, as
 * the provider last answered a fast request on the key. A key no fast
 * request has settled has none.
 */
export const FAST_ACCESS = {
  /** The provider ran a fast request on the key. */
  ENABLED: "enabled",
  /** The provider refused a fast request on the key against a fast limit of 0: its organization was never granted fast mode. */
  NOT_ENABLED: "not_enabled",
} as const;

export type FastAccess = (typeof FAST_ACCESS)[keyof typeof FAST_ACCESS];

/** Why a save kept nothing. */
export const PROVIDER_KEY_REJECTION = {
  /** The provider refused the key. */
  INVALID: "invalid",
  /** The key is the other provider's, by its prefix; nothing was sent to either. */
  WRONG_PROVIDER: "wrong_provider",
  /** The provider could not be asked, or did not answer; the same key may be tried again. */
  UNREACHABLE: "unreachable",
  /** The account saved too many keys in too short a time; nothing was sent to the provider. */
  TOO_MANY_TRIES: "too_many_tries",
  /** Google refused to run a paid model on the key: its project is on the free tier, or wants billing set up. */
  NEEDS_BILLING: "needs_billing",
  /** Google refused the key's paid project for its billing account's Prepay credit running out. */
  OUT_OF_CREDIT: "out_of_credit",
  /** Google refuses the key as an unrestricted standard key, which it runs once it is restricted to the Gemini API. */
  UNRESTRICTED_KEY: "unrestricted_key",
  /** Google blocked the key as leaked; only a new key runs. */
  LEAKED_KEY: "leaked_key",
  /** Google wants the key's project verified, or its billing account's balance paid. */
  NEEDS_VERIFICATION: "needs_verification",
} as const;

export type ProviderKeyRejection =
  (typeof PROVIDER_KEY_REJECTION)[keyof typeof PROVIDER_KEY_REJECTION];

/** No subscription id we mint is longer; one past it is none of ours. */
const SUBSCRIPTION_ID_MAX_CHARS = 64;

/** No name the account gives a subscription is longer, which its row and the start chip draw whole. */
export const SUBSCRIPTION_LABEL_MAX_CHARS = 60;

/** No account holds more subscriptions of a kind than an order names. */
const SUBSCRIPTION_ORDER_MAX = 50;

export const PROVIDER_KEY_BOUNDS = {
  /** No provider key is shorter; a paste this short is no key. */
  MIN_KEY_CHARS: 20,
  /** No provider key is longer; a paste past it is no key. */
  MAX_KEY_CHARS: 512,
} as const;

/** The query `DELETE` names its provider in, the kind where it is not an API key, and the subscription where it is not the first of its kind. */
export const PROVIDER_KEY_QUERY = {
  PROVIDER: "provider",
  KIND: "kind",
  SUBSCRIPTION_ID: "subscriptionId",
} as const;

const providerSchema = EffectSchema.Literals(Object.values(PROVIDER_KEY_PROVIDER));

/** A stored credential's kind, as a request names it; a request that names none means an API key. */
export const providerKeyKindSchema = EffectSchema.Literals(Object.values(PROVIDER_KEY_KIND));

/** One of the account's subscriptions of a kind, by its id; a request that names none means the first of its kind in the account's order. */
export const subscriptionIdSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(SUBSCRIPTION_ID_MAX_CHARS),
);

/** What the account sees of one stored key: never the key, only what tells it apart. */
const providerKeySummarySchema = EffectSchema.Struct({
  provider: itemKind(providerSchema),
  /** The key's own prefix and its last four characters, as `sk-ant-…abcd`. */
  hint: EffectSchema.String,
  /** When this key was saved, in epoch milliseconds; a replaced key is added anew. */
  addedAt: countedNumber,
  /** A status this build does not know reads as unchecked, which neither pays nor refuses. */
  status: literalsReadingUnknown(
    Object.values(PROVIDER_KEY_STATUS),
    PROVIDER_KEY_STATUS.UNVERIFIED,
  ),
  /** When the status was last set, in epoch milliseconds. */
  statusAt: countedNumber,
  /** When a plan's reached limit resets, in epoch milliseconds, where the provider said; absent otherwise. */
  limitResetsAt: EffectSchema.optionalKey(countedNumber),
  /** The key's own id, which a reorder names it by among its provider's plans; absent from a service that predates it. */
  id: EffectSchema.optionalKey(EffectSchema.String),
  /** Where the key stands in its provider's order, among its plans; absent from a service that predates it, which pays with it last. */
  position: EffectSchema.optionalKey(countedNumber),
  /** The name the account gave it; absent for the name it is shown by default. */
  label: EffectSchema.optionalKey(EffectSchema.String),
});

export type ProviderKeySummary = typeof providerKeySummarySchema.Type;

/** Whether the keys hold an OpenAI API key the service can open, which dictation and voice run on. */
export function savesOpenAiKey(keys: readonly ProviderKeySummary[]): boolean {
  const key = keys.find((one) => one.provider === PROVIDER_KEY_PROVIDER.OPENAI);

  return key !== undefined && key.status !== PROVIDER_KEY_STATUS.UNREADABLE;
}

/** How much of its usage window a plan has used, as a turn on it last heard its harness report. */
const planUsageSchema = EffectSchema.Struct({
  /** The share of the window used, in percent. */
  usedPercent: countedNumber,
  /** How long the window is, in minutes, where the harness said. */
  windowMins: EffectSchema.optionalKey(countedNumber),
  /** The model the window alone counts, as its provider names it ("Opus"); absent for a window on every model. */
  model: EffectSchema.optionalKey(EffectSchema.String),
  /** When the window resets, in epoch milliseconds, where the harness said. */
  resetsAt: EffectSchema.optionalKey(countedNumber),
});

export type PlanUsage = typeof planUsageSchema.Type;

/** What the account sees of one stored subscription credential: never the credential, only what tells it apart. */
const subscriptionKeySummarySchema = EffectSchema.Struct({
  ...providerKeySummarySchema.fields,
  kind: itemKind(providerKeyKindSchema),
  /** The subscription's own id, which a rename, a reorder, a replace, and a removal name it by. */
  id: EffectSchema.String,
  /** Where it stands in the account's order of its kind, the first paying first; the answer lists them in this order. */
  position: countedNumber,
  /** The name the account gave it; absent for the name it is shown by default. */
  label: EffectSchema.optionalKey(EffectSchema.String),
  /** The email of the account a ChatGPT subscription signed in as, where its sign-in named one; absent for every other kind. */
  email: EffectSchema.optionalKey(EffectSchema.String),
  /**
   * Whether the plan pays for the account's coding agents by default, as
   * "Use my Claude plan for coding agents" says; on once it is connected.
   * A service that predates the default answers none, which reads as on.
   */
  forAgents: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** How much of its shortest usage window it has used, as last heard, for a client from before `usageWindows`; absent until heard, and once that window has reset. */
  usage: EffectSchema.optionalKey(planUsageSchema),
  /** Every usage window it is counted in, the shortest first, as last heard: the 5-hour session and the week; a window that has reset since is left out. */
  usageWindows: EffectSchema.optionalKey(EffectSchema.Array(planUsageSchema)),
  /** When its usage windows were last heard, in epoch milliseconds, where that is known. */
  usageHeardAt: EffectSchema.optionalKey(countedNumber),
  /** How many rate-limit reset credits a ChatGPT plan holds, as its usage read last counted; absent until counted. */
  resetCredits: EffectSchema.optionalKey(countedNumber),
  /** When each credit ChatGPT listed expires, in epoch milliseconds, soonest first and null for one that never expires; absent where it listed none. The first is the one a spend uses. */
  resetCreditExpiries: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.NullOr(countedNumber)),
  ),
});

/** How ChatGPT took a reset credit's spend, as Codex's app-server names it. */
export const RESET_CREDIT_OUTCOME = {
  /** One credit spent: the limit is lifted. */
  RESET: "reset",
  /** No limit stood to lift, so nothing was spent. */
  NOTHING_TO_RESET: "nothingToReset",
  /** The plan holds no credit. */
  NO_CREDIT: "noCredit",
  /** This very spend was taken before, as a retry finds it: no second credit spent. */
  ALREADY_REDEEMED: "alreadyRedeemed",
} as const;

export type ResetCreditOutcome = (typeof RESET_CREDIT_OUTCOME)[keyof typeof RESET_CREDIT_OUTCOME];

export type SubscriptionKeySummary = typeof subscriptionKeySummarySchema.Type;

/**
 * The account's keys (GET, DELETE, and every PUT's answer), with why a save
 * kept nothing where it did. `keys` holds its API keys alone, as every
 * desktop reads them; its subscription credentials stand apart, so a desktop
 * that knows no kind never reads one as an API key.
 */
export const providerKeysAnswerSchema = EffectSchema.Struct({
  /** A key of a provider or a kind this build does not know is left out, as is a subscription's. */
  keys: arrayReadingKnown(providerKeySummarySchema),
  subscriptions: EffectSchema.optionalKey(arrayReadingKnown(subscriptionKeySummarySchema)),
  /** A rejection this build does not know reads as the provider refusing the key. */
  rejected: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(PROVIDER_KEY_REJECTION), PROVIDER_KEY_REJECTION.INVALID),
  ),
  /**
   * Set where a ChatGPT sign-in was removed without OpenAI confirming its
   * renewable session revoked: we hold it no longer, and the account may
   * disconnect the app in ChatGPT's settings to end it there.
   */
  revocationUnconfirmed: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  /** How a reset credit's spend went, on the spend's own answer alone; an outcome this build does not know reads as none said. */
  resetCredit: optionalReadingUnknown(EffectSchema.Literals(Object.values(RESET_CREDIT_OUTCOME))),
});

export type ProviderKeysAnswer = typeof providerKeysAnswerSchema.Type;

/**
 * A pasted key with every whitespace character taken out, then bounded. Note
 * that we strip inside the key too, not only its ends, because no provider's
 * key holds whitespace and `claude setup-token` wraps its token at the
 * terminal's width, so a copy of it carries a line break and an indent.
 */
const pastedKeySchema = EffectSchema.String.pipe(
  EffectSchema.decodeTo(
    EffectSchema.String.check(
      EffectSchema.isMinLength(PROVIDER_KEY_BOUNDS.MIN_KEY_CHARS),
      EffectSchema.isMaxLength(PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS),
    ),
    SchemaTransformation.transform({
      decode: (pasted) => pasted.replace(/\s/gu, ""),
      encode: (key) => key,
    }),
  ),
);

const readPastedKey = EffectSchema.decodeUnknownOption(pastedKeySchema);

/**
 * Whether a paste could be a key at all, by the bounds a save's request is
 * decoded by. Note that a form asks this before it sends, because a paste
 * outside them is refused as the act's input, which reads as a save the
 * service never answered rather than as no key.
 */
export function pastedKeyFits(pasted: string): boolean {
  return Option.isSome(readPastedKey(pasted));
}

/** The prefix a hint keeps: `sk-` and the one lowercase word after it that names the key's kind, as `sk-ant-` or `sk-proj-`, or Cursor's `crsr_`. */
const HINT_PREFIX = /^(?:sk-(?:[a-z]+-)?|crsr_)/u;
const HINT_TAIL_CHARS = 4;

/** The hint an account is shown of a key: its prefix and its last four characters, as `sk-ant-…abcd`, never the key. */
export function pastedKeyHint(revealed: string): string {
  const prefix = HINT_PREFIX.exec(revealed)?.[0] ?? "";

  return `${prefix}…${revealed.slice(-HINT_TAIL_CHARS)}`;
}

/**
 * Saving a key for a provider (PUT); a request naming no kind saves an API
 * key. A credential replaces the one of its kind its id names, keeping that
 * one's place and name, or is added at the bottom of the account's order
 * where `add` says so; where it names neither, an API key is added and a
 * subscription replaces the first of its kind.
 */
export const providerKeySaveRequestSchema = EffectSchema.Struct({
  provider: providerSchema,
  kind: EffectSchema.optionalKey(providerKeyKindSchema),
  key: pastedKeySchema,
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/** The subscription kinds, which alone carry a default for the account's coding agents. */
const subscriptionKindSchema = EffectSchema.Literals([
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  PROVIDER_KEY_KIND.GEMINI_PLAN,
]);

/** A subscription's name as the account gives it, or none to have it shown by its default name again. */
const subscriptionLabelSchema = EffectSchema.NullOr(
  EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(SUBSCRIPTION_LABEL_MAX_CHARS),
  ),
);

/**
 * Spending one of a ChatGPT plan's reset credits (POST): the plan, and the
 * key the press minted, which a retry sends again so ChatGPT spends one
 * credit for it.
 */
export const providerKeyResetCreditRequestSchema = EffectSchema.Struct({
  subscriptionId: subscriptionIdSchema,
  idempotencyKey: wireUuidSchema,
});

/** A plan's usage checked again now, however fresh its reading (POST): the plan. */
export const planUsageRefreshRequestSchema = EffectSchema.Struct({
  subscriptionId: subscriptionIdSchema,
});

/**
 * Naming one of the account's subscriptions or API keys (PUT): the
 * provider, its kind, its id, and its new name, or none for its default.
 * One the account does not hold changes nothing.
 */
export const subscriptionLabelRequestSchema = EffectSchema.Struct({
  provider: providerSchema,
  kind: providerKeyKindSchema,
  subscriptionId: subscriptionIdSchema,
  label: subscriptionLabelSchema,
});

/**
 * Reordering the account's subscriptions of a kind (PUT), first paying
 * first: the ids in their new order, the provider's API key's among them
 * where it stands between its plans. One the account does not hold is
 * passed over, and one it holds that the order leaves out keeps its place
 * after those named.
 */
export const subscriptionOrderRequestSchema = EffectSchema.Struct({
  provider: providerSchema,
  kind: providerKeyKindSchema,
  subscriptionIds: EffectSchema.Array(subscriptionIdSchema).check(
    EffectSchema.isMaxLength(SUBSCRIPTION_ORDER_MAX),
  ),
});

/**
 * Turning a connected plan's default for the account's coding agents on or
 * off (PATCH): the provider and the subscription's kind, the subscription
 * where it is not the first of its kind, and whether it pays for them
 * unless Start picks another payer. A plan the account does not hold
 * changes nothing, and the answer shows it absent.
 */
export const providerKeyForAgentsRequestSchema = EffectSchema.Struct({
  provider: providerSchema,
  kind: subscriptionKindSchema,
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
  forAgents: EffectSchema.Boolean,
});

/**
 * How a ChatGPT plan's connection through Codex's device-code login
 * stands, as a poll answers it: still waiting for the code to be entered,
 * connected, or one of a fixed set of failures. A failure is answered as a
 * fixed sentence of ours (`CHATGPT_DEVICE_FAILURE_MESSAGE`) and never in
 * OpenAI's words.
 */
export const CHATGPT_DEVICE_LOGIN = {
  /** The code has not been entered yet; poll again after the interval. */
  PENDING: "pending",
  /** The plan is connected, replacing whichever ChatGPT sign-in the account held. */
  CONNECTED: "connected",
  /** The code was not entered before it lapsed. */
  EXPIRED: "expired",
  /** OpenAI refused the login, or answered nothing a sign-in could be kept from. */
  REFUSED: "refused",
  /** The login was canceled, replaced by a newer one, or is none of the account's. */
  CANCELED: "canceled",
} as const;

export type ChatGptDeviceLoginOutcome =
  (typeof CHATGPT_DEVICE_LOGIN)[keyof typeof CHATGPT_DEVICE_LOGIN];

/** How a login settled, which every poll after the one that settled it answers again. */
export type ChatGptDeviceSettled =
  | typeof CHATGPT_DEVICE_LOGIN.CONNECTED
  | typeof CHATGPT_DEVICE_LOGIN.EXPIRED
  | typeof CHATGPT_DEVICE_LOGIN.REFUSED;

/** The one sentence each failure is answered with. */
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

/** No login id we mint is longer; one past it is none of ours. */
const CHATGPT_DEVICE_LOGIN_ID_MAX_CHARS = 64;

/**
 * A device-code connection begun (POST): the login the panel polls and
 * cancels by, the code the account enters at the verification page, how
 * often to poll, and when the code lapses, in epoch milliseconds. What
 * claims the sign-in at OpenAI stays on the service.
 */
export const chatGptDeviceStartAnswerSchema = EffectSchema.Struct({
  loginId: EffectSchema.String,
  userCode: EffectSchema.String,
  verificationUrl: EffectSchema.String,
  intervalSeconds: countedNumber,
  expiresAt: countedNumber,
});

export type ChatGptDeviceStartAnswer = typeof chatGptDeviceStartAnswerSchema.Type;

/**
 * A device-code connection begun (POST): whether it adds a subscription at
 * the bottom of the account's order rather than replacing its first. A
 * start that sends no body replaces, as every desktop before it does.
 */
export const chatGptDeviceStartRequestSchema = EffectSchema.Struct({
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/** A poll or a cancel of a device-code connection (POST), by the login its start answered. */
export const chatGptDeviceLoginRequestSchema = EffectSchema.Struct({
  loginId: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(CHATGPT_DEVICE_LOGIN_ID_MAX_CHARS),
  ),
});

/**
 * How a device-code connection stands (a poll's answer, and a cancel's):
 * its outcome, the fixed sentence of a failure, and the account's keys as
 * they then stand once it connected.
 */
export const chatGptDevicePollAnswerSchema = EffectSchema.Struct({
  /** An outcome this build does not know reads as refused, which ends the poll. */
  outcome: literalsReadingUnknown(
    Object.values(CHATGPT_DEVICE_LOGIN),
    CHATGPT_DEVICE_LOGIN.REFUSED,
  ),
  message: EffectSchema.optionalKey(EffectSchema.String),
  keys: EffectSchema.optionalKey(providerKeysAnswerSchema),
});

export type ChatGptDevicePollAnswer = typeof chatGptDevicePollAnswerSchema.Type;

/**
 * How a Google AI plan's login stands, as a wait, a code, and a cancel
 * answer it. The service runs `agy`'s own login in a short-lived sandbox of
 * the account's: it boots, prints the address the account signs in with
 * Google at, takes the code Google shows back, and writes the sign-in `agy`
 * keeps, which the service seals. A failure is answered as a fixed sentence
 * of ours (`GEMINI_PLAN_LOGIN_FAILURE_MESSAGE`), never in `agy`'s words.
 */
export const GEMINI_PLAN_LOGIN = {
  /** The login's sandbox is still starting `agy`; no address yet. */
  STARTING: "starting",
  /** `agy` printed the address to sign in at, and waits for the code Google shows. */
  AWAITING_CODE: "awaiting_code",
  /** The code went to `agy`, which is signing in with it. */
  SIGNING_IN: "signing_in",
  /** The plan is connected, replacing whichever Google AI plan the account held. */
  CONNECTED: "connected",
  /** The login was not finished before it lapsed. */
  EXPIRED: "expired",
  /** `agy` did not sign in, or its sandbox could not run the login. */
  REFUSED: "refused",
  /** The login was canceled, or is none of the account's. */
  CANCELED: "canceled",
} as const;

export type GeminiPlanLoginOutcome = (typeof GEMINI_PLAN_LOGIN)[keyof typeof GEMINI_PLAN_LOGIN];

/** How a login settled, which every wait after the one that settled it answers again. */
export type GeminiPlanLoginSettled =
  | typeof GEMINI_PLAN_LOGIN.CONNECTED
  | typeof GEMINI_PLAN_LOGIN.EXPIRED
  | typeof GEMINI_PLAN_LOGIN.REFUSED;

/** Whether a login still stands: starting, waiting for its code, or signing in. */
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

/** The one sentence each failure is answered with. */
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

/** No login id we mint is longer; one past it is none of ours. */
const GEMINI_PLAN_LOGIN_ID_MAX_CHARS = 64;

/** No code Google shows, nor the address of the page it lands on, is longer; a paste past it is neither. */
const GEMINI_PLAN_CODE_MAX_CHARS = 4096;

/** A Google AI plan's login begun (POST): the login to wait on and send the code to, how often to ask after it, and when it lapses, in epoch milliseconds. */
export const geminiPlanLoginStartAnswerSchema = EffectSchema.Struct({
  loginId: EffectSchema.String,
  intervalSeconds: countedNumber,
  expiresAt: countedNumber,
});

export type GeminiPlanLoginStartAnswer = typeof geminiPlanLoginStartAnswerSchema.Type;

/**
 * A Google AI plan's login begun (POST): where the plan it connects lands,
 * added at the bottom of the account's order (`add`), or in place of the
 * plan of this id. A start that sends no body, as every client before the
 * plans' shared list does, replaces the account's first.
 */
export const geminiPlanLoginStartRequestSchema = EffectSchema.Struct({
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
});

export type GeminiPlanLoginStartRequest = typeof geminiPlanLoginStartRequestSchema.Type;

/** A wait on or a cancel of a Google AI plan's login (POST), by the login its start answered. */
export const geminiPlanLoginRequestSchema = EffectSchema.Struct({
  loginId: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(GEMINI_PLAN_LOGIN_ID_MAX_CHARS),
  ),
});

/**
 * The code Google showed the account, or the whole address of the page it
 * landed on, as `agy` takes either (POST), for the login its start
 * answered. It goes to `agy` alone, which exchanges it; the service never
 * keeps or reads it.
 */
export const geminiPlanLoginCodeRequestSchema = EffectSchema.Struct({
  ...geminiPlanLoginRequestSchema.fields,
  code: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(GEMINI_PLAN_CODE_MAX_CHARS),
  ),
});

/**
 * How a Google AI plan's login stands (a poll's, a code's, and a cancel's
 * answer): its outcome, the address to sign in at while it waits for the
 * code, the fixed sentence of a failure, and the account's keys as they
 * then stand once it connected.
 */
export const geminiPlanLoginPollAnswerSchema = EffectSchema.Struct({
  /** An outcome this build does not know reads as refused, which ends the wait. */
  outcome: literalsReadingUnknown(Object.values(GEMINI_PLAN_LOGIN), GEMINI_PLAN_LOGIN.REFUSED),
  /** Google's sign-in page for this login, as `agy` printed it; present while it waits for the code. */
  loginUrl: EffectSchema.optionalKey(EffectSchema.String),
  message: EffectSchema.optionalKey(EffectSchema.String),
  keys: EffectSchema.optionalKey(providerKeysAnswerSchema),
});

export type GeminiPlanLoginPollAnswer = typeof geminiPlanLoginPollAnswerSchema.Type;

/** What a plan of the provider's is called wherever a surface names it and the account gave it no name. */
export const PLAN_NAME = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: "Claude plan",
  [PROVIDER_KEY_PROVIDER.OPENAI]: "Codex plan",
  [PROVIDER_KEY_PROVIDER.CURSOR]: "Cursor plan",
  [PROVIDER_KEY_PROVIDER.GOOGLE]: "Google AI plan",
} as const satisfies Record<ProviderKeyProvider, string>;

/** What a plan is named by: the name the account gave it, the ChatGPT account it signed in as, and when it was added. */
export interface NamedPlan {
  readonly id: string;
  readonly label?: string | undefined;
  readonly email?: string | undefined;
  readonly addedAt: number;
}

/**
 * Each of the provider's plans' name by its id, as Settings lists them and
 * a limit's notice names them: the name the account gave it, else the
 * ChatGPT account it signed in as, else its plan's name, numbered by when it
 * was added where the account holds more than one, so a plan keeps its
 * number however it is reordered.
 */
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

/** An API key's name wherever a surface names it: the name the account gave it, else its masked hint ("API key · sk-…a91F"). */
export function apiKeyName(key: {
  readonly label?: string | null | undefined;
  readonly hint: string;
}): string {
  return key.label ?? `API key · ${key.hint}`;
}
