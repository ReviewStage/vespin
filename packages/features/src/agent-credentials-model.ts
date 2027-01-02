import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { SERVER_SECTION, type ServerSection } from "./agent-servers-model.js";
import type {
  ProviderKeysAnswerView,
  ProviderKeysCopyParams,
  SubscriptionLabelParams,
  SubscriptionOrderParams,
} from "./agent-view.js";
import { HARNESS_SPEC, harnessOfProvider } from "./harness-spec.js";
import { INTEGRATION_STATUS_WORDS } from "./integration-status-words.js";
import { INTEGRATION_STATUS } from "./integration-wire.js";
import { MODEL_PROVIDER, MODEL_PROVIDERS, type ModelProvider } from "./models-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import {
  type AvailableConnection,
  apiKeyName,
  type DetectedPastedKey,
  type NamedPlan,
  type OtherWorkspaceProviders,
  PASTED_KEY_REJECTION,
  type PastedKeyKind,
  type PastedKeyRejection,
  PLAN_NAME,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_STATUS,
  type ProviderKeyRejection,
  type ProviderKeyStatus,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  planLimitResetsAt,
  planNamesOf,
  planStopped,
  planStoppedUntil,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";
import { dueText } from "./time-format.js";
import { SIGNED_OUT_WORDS, VERB } from "./words.js";
import { managesWorkspace } from "./workspace-role.js";
import type { Workspace } from "./workspace-wire.js";

export type CredentialProvider =
  | typeof PROVIDER_KEY_PROVIDER.ANTHROPIC
  | typeof PROVIDER_KEY_PROVIDER.OPENAI
  | typeof PROVIDER_KEY_PROVIDER.CURSOR
  | typeof PROVIDER_KEY_PROVIDER.GOOGLE;

export type PlanProvider =
  | typeof PROVIDER_KEY_PROVIDER.ANTHROPIC
  | typeof PROVIDER_KEY_PROVIDER.OPENAI
  | typeof PROVIDER_KEY_PROVIDER.GOOGLE;

export interface HarnessInfo {
  readonly name: string;
  readonly mark: ModelProvider;
  readonly keyName: string;
  readonly keyNoun: string;
  readonly keyUrl: string;
  readonly keySite: string;
  readonly keyExample: string;
  readonly keyRule?: string;
  readonly keyLoss: string;
}

export const HARNESS_INFO = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    name: HARNESS_SPEC[RUNNER_HARNESS.CLAUDE_CODE].shortName,
    mark: MODEL_PROVIDER.ANTHROPIC,
    keyName: "Anthropic",
    keyNoun: "an Anthropic key",
    keyUrl: "https://console.anthropic.com/settings/keys",
    keySite: "Anthropic Console",
    keyExample: "sk-ant-api03-…",
    keyLoss: `Agents on Anthropic models won't start without a ${PLAN_NAME[PROVIDER_KEY_PROVIDER.ANTHROPIC]}.`,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    name: HARNESS_SPEC[RUNNER_HARNESS.CODEX].shortName,
    mark: MODEL_PROVIDER.OPENAI,
    keyName: "OpenAI",
    keyNoun: "an OpenAI key",
    keyUrl: "https://platform.openai.com/api-keys",
    keySite: "OpenAI Platform",
    keyExample: "sk-proj-…",
    keyLoss: `Agents on OpenAI models won't start without a ${PLAN_NAME[PROVIDER_KEY_PROVIDER.OPENAI]}. Calls will be off.`,
  },
  [PROVIDER_KEY_PROVIDER.CURSOR]: {
    name: HARNESS_SPEC[RUNNER_HARNESS.CURSOR].shortName,
    mark: MODEL_PROVIDER.CURSOR,
    keyName: "Grok Build",
    keyNoun: "a Grok Build key",
    keyUrl: "https://cursor.com/dashboard/api",
    keySite: "Grok Build's dashboard",
    keyExample: "grok_…",
    keyRule: "Use a personal User API key, not a Team or Admin key.",
    keyLoss: "Grok Build agents won't start without a Grok Build API key.",
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    name: HARNESS_SPEC[RUNNER_HARNESS.GEMINI].shortName,
    mark: MODEL_PROVIDER.GOOGLE,
    keyName: "Gemini",
    keyNoun: "a Gemini key",
    keyUrl: "https://aistudio.google.com/apikey",
    keySite: "Google AI Studio",
    keyExample: "AIza…",
    keyLoss: "Gemini agents won't start without a Gemini API key.",
  },
} as const satisfies Record<CredentialProvider, HarnessInfo>;

export interface HarnessPlan {
  readonly planName: string;
  readonly plan: SubscriptionKeySummary["kind"];
}

export const HARNESS_PLAN = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    planName: PLAN_NAME[PROVIDER_KEY_PROVIDER.ANTHROPIC],
    plan: HARNESS_SPEC[RUNNER_HARNESS.CLAUDE_CODE].plan,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    planName: PLAN_NAME[PROVIDER_KEY_PROVIDER.OPENAI],
    plan: HARNESS_SPEC[RUNNER_HARNESS.CODEX].plan,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    planName: PLAN_NAME[PROVIDER_KEY_PROVIDER.GOOGLE],
    plan: HARNESS_SPEC[RUNNER_HARNESS.GEMINI].plan,
  },
} as const satisfies Record<PlanProvider, HarnessPlan>;

export function keepsPlan(provider: CredentialProvider): provider is PlanProvider {
  return HARNESS_SPEC[harnessOfProvider(provider)].plan !== undefined;
}

export const HARNESSES_DRAWN: readonly CredentialProvider[] = MODEL_PROVIDERS;

export const CREDENTIAL_WORDS = {
  READ_FAILED: "Couldn't load your keys.",
  SIGNED_OUT: SIGNED_OUT_WORDS,
  ADD: "Add",
  ADDING: "Adding",
  REFRESH_USAGE: "Refresh usage",
  REFRESHING_USAGE: "Refreshing usage…",
  USAGE_REFRESHED: "Usage refreshed",
  REFRESH_USAGE_FAILED: "Couldn't refresh usage.",
  AT_LIMIT: "At its limit",
  BACK_AT: "back at",
  RENAME: "Rename",
  PLAN_NAME: "Plan name",
  KEY_NAME: "Key name",
  RECONNECT: VERB.RECONNECT,
  SIGN_IN_AGAIN: "Sign in again",
  MANAGE_USAGE: "Manage usage in ChatGPT",
  USAGE_CAP: "Usage cap…",
  USAGE_CAP_TITLE: "Usage cap",
  CAP_THIS_PLAN: "Cap this plan",
  STOP_AT: "Stop at",
  CAPPED_WORDS: "Agents move on to your next plan once its 5-hour or weekly usage reaches this.",
  NO_CAP_WORDS:
    "No cap. Agents use this plan up to its usage limit, including any usage credits you've turned on.",
  SAVE: "Save",
  SAVING: "Saving",
  STOPS_AT: "Stops at",
  STOPPED_AT: "Stopped at",
  STOP_AT_FAILED: "Couldn't change where this plan stops. Try again.",
  PAUSED: "Paused",
  PAUSE_FAILED: "Couldn't pause or resume it. Try again.",
  USING_RESET: "Using reset",
  API_KEY: "API key",
  ADD_API_KEY: "Add API key",
  CUSTOM_ENDPOINT: "Custom endpoint",
  ADD_CUSTOM_ENDPOINT: "Add custom endpoint",
  FROM_OTHER_WORKSPACES: "From other workspaces",
  COPY_FAILED: "Couldn't add your connections. Try again.",
  COPY_PARTIAL: "Some connections are no longer available. Check your plans & API keys.",
  CANCEL: "Cancel",
  TOKEN_EXAMPLE: "sk-ant-oat01-…",
  CHECKING: "Checking",
  ACCEPTED: "Connected",
  DISCONNECT: "Disconnect",
  DISCONNECTING: "Disconnecting",
  DELETE_KEY: "Delete key",
  DELETING: "Deleting",
  REPLACE_KEY: "Replace key",
  RUN_SETUP_TOKEN: "Run this in a terminal",
  PASTE_TOKEN: "Paste the token it prints",
  CREATE_KEY: "Create an API key",
  PASTE_KEY: "Paste the key",
  RUN_THEN_PASTE: "Run in a terminal, then paste the token",
  TOKEN: "Token",
  KEY: "Key",
  ANTHROPIC_KEY_CHECK: `${PRODUCT_NAME} sends Anthropic a small request to check the key.`,
  AUTH_TOKEN: "Auth token",
  BASE_URL: "Custom base URL",
  BASE_URL_OPTIONAL: "Custom base URL (optional)",
  ENDPOINT_BASE_URL: "Base URL",
  BASE_URL_EXAMPLE: "https://gateway.example.com",
  BASE_URL_INVALID: "Enter an http or https address.",
  SETUP_TOKEN_COMMAND: "claude setup-token",
  SETUP_TOKEN_COMMAND_LABEL: "Setup-token command",
  COMMAND: "command",
  TOKEN_INVALID: "Token rejected",
  TOKEN_QUOTA: "Out of usage on your Claude plan.",
  TOKEN_UNREADABLE: "This token can no longer be loaded. Paste a new one.",
  TOKEN_REFUSED_BY_ORG:
    "Your organization turned off Claude subscription access for Claude Code. Ask an Anthropic admin to turn it back on, or add an API key.",
  SIGN_IN_EXPIRED: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.EXPIRED],
  CHATGPT_UNREADABLE: "This sign-in can no longer be loaded.",
  CHATGPT_INELIGIBLE:
    "OpenAI says this account's plan doesn't include Codex. Sign in again to use another.",
  GEMINI_FREE_TIER:
    "This key's Google Cloud project is on the free tier, which can't run this model. Set up billing for it in AI Studio, then paste the key again.",
  CURSOR_KEY_REJECTED:
    "Grok Build rejected this key. Replace it with a personal User API key from Grok Build's dashboard.",
  CURSOR_FREE_PLAN: "Paid Grok Build plan required",
  REVOCATION_UNCONFIRMED: `${PRODUCT_NAME} signed out of Codex, but OpenAI didn't confirm it ended. To end it there too, remove ${PRODUCT_NAME} in your ChatGPT settings.`,
  SAVE_TOKEN_FAILED: "Couldn't save the token. Try again.",
  SAVE_KEY_FAILED: "Couldn't save the key. Try again.",
  NO_WORKSPACE_KEYS: "No keys yet",
  DELETE_KEY_FAILED: "Couldn't delete the key. Try again.",
  CLAUDE_DISCONNECT_FAILED: "Couldn't disconnect your Claude plan. Try again.",
  CHATGPT_DISCONNECT_FAILED: "Couldn't disconnect your Codex plan. Try again.",
  GEMINI_DISCONNECT_FAILED: "Couldn't disconnect your Google AI plan. Try again.",
  REORDER_FAILED: "Couldn't reorder. Try again.",
  RENAME_FAILED: "Couldn't rename it. Try again.",
} as const;

export interface CredentialRemovalWords {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
  readonly running: string;
  readonly failed: string;
}

export const PLAN_DISCONNECT_WORDS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    title: "Disconnect your Claude plan?",
    body: `Claude agents stop running on your Claude plan, and ${PRODUCT_NAME} deletes its token.`,
    verb: "Disconnect Claude plan",
    running: CREDENTIAL_WORDS.DISCONNECTING,
    failed: CREDENTIAL_WORDS.CLAUDE_DISCONNECT_FAILED,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    title: "Disconnect your Codex plan?",
    body: `Codex agents stop running on this plan, and ${PRODUCT_NAME} signs out of it.`,
    verb: "Disconnect Codex plan",
    running: CREDENTIAL_WORDS.DISCONNECTING,
    failed: CREDENTIAL_WORDS.CHATGPT_DISCONNECT_FAILED,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    title: "Disconnect your Google AI plan?",
    body: `Gemini agents stop running on this plan, and ${PRODUCT_NAME} deletes its sign-in.`,
    verb: "Disconnect Google AI plan",
    running: CREDENTIAL_WORDS.DISCONNECTING,
    failed: CREDENTIAL_WORDS.GEMINI_DISCONNECT_FAILED,
  },
} as const satisfies Record<PlanProvider, CredentialRemovalWords>;

export function keyRemovalWords(provider: CredentialProvider): CredentialRemovalWords {
  const harness = HARNESS_INFO[provider];

  return {
    title: `Delete your ${harness.keyName} ${CREDENTIAL_WORDS.API_KEY}?`,
    body: harness.keyLoss,
    verb: CREDENTIAL_WORDS.DELETE_KEY,
    running: CREDENTIAL_WORDS.DELETING,
    failed: CREDENTIAL_WORDS.DELETE_KEY_FAILED,
  };
}

export function plansOf<Plan extends SubscriptionKeySummary>(
  answer: { readonly subscriptions?: readonly Plan[] | undefined },
  provider: CredentialProvider,
): readonly Plan[] {
  if (!keepsPlan(provider)) return [];
  const { plan } = HARNESS_PLAN[provider];

  return (answer.subscriptions ?? [])
    .filter((one) => one.kind === plan)
    .toSorted((a, b) => a.position - b.position);
}

export function keysOf<Key extends ProviderKeySummary>(
  answer: { readonly keys: readonly Key[] },
  provider: CredentialProvider,
): readonly Key[] {
  return answer.keys.filter((one) => one.provider === provider);
}

export type Credential<
  Plan extends SubscriptionKeySummary = SubscriptionKeySummary,
  Key extends ProviderKeySummary = ProviderKeySummary,
> = { readonly plan: Plan; readonly id: string } | { readonly key: Key; readonly id: string };

function placeOf(credential: Credential): number {
  return "plan" in credential
    ? credential.plan.position
    : (credential.key.position ?? Number.POSITIVE_INFINITY);
}

function addedOf(credential: Credential): number {
  return "plan" in credential ? credential.plan.addedAt : credential.key.addedAt;
}

const KEY_WITHOUT_ID = "api-key";

export function credentialsOf<Plan extends SubscriptionKeySummary, Key extends ProviderKeySummary>(
  plans: readonly Plan[],
  keys: readonly Key[],
): readonly Credential<Plan, Key>[] {
  const all: readonly Credential<Plan, Key>[] = [
    ...plans.map((plan) => ({ plan, id: plan.id })),
    ...keys.map((key) => ({ key, id: key.id ?? KEY_WITHOUT_ID })),
  ];

  return all.toSorted((a, b) => placeOf(a) - placeOf(b) || addedOf(a) - addedOf(b));
}

function planKindOf(provider: CredentialProvider): SubscriptionOrderParams["kind"] {
  return keepsPlan(provider) ? HARNESS_PLAN[provider].plan : PROVIDER_KEY_KIND.API_KEY;
}

export function credentialRenamed(
  provider: CredentialProvider,
  credentials: readonly Credential[],
  subscriptionId: string,
  label: string,
): Omit<SubscriptionLabelParams, "workspaceId"> {
  const plan = credentials.some((one) => "plan" in one && one.id === subscriptionId);

  return {
    provider,
    kind: plan ? planKindOf(provider) : PROVIDER_KEY_KIND.API_KEY,
    subscriptionId,
    label,
  };
}

export function credentialMoved(
  provider: CredentialProvider,
  credentials: readonly Credential[],
  from: number,
  to: number,
): Omit<SubscriptionOrderParams, "workspaceId"> | undefined {
  const ids = credentials.map((credential) => credential.id);
  const [moved] = ids.splice(from, 1);

  if (moved === undefined || from === to) return undefined;
  ids.splice(to, 0, moved);

  return { provider, kind: planKindOf(provider), subscriptionIds: ids };
}

export type PlanPlacement = { readonly subscriptionId: string } | { readonly add: true };

export function planPlacement(subscriptionId: string | undefined): PlanPlacement {
  return subscriptionId === undefined ? { add: true } : { subscriptionId };
}

export function planStanding(plan: SubscriptionKeySummary): boolean {
  return (
    plan.status === PROVIDER_KEY_STATUS.UNVERIFIED ||
    plan.status === PROVIDER_KEY_STATUS.VERIFIED ||
    plan.status === PROVIDER_KEY_STATUS.LIMIT_REACHED
  );
}

export function connectedPlans(
  answer: Pick<ProviderKeysAnswer, "subscriptions">,
): readonly SubscriptionKeySummary[] {
  return HARNESSES_DRAWN.flatMap((provider) => plansOf(answer, provider)).filter(planStanding);
}

export function usageNeverRead(plan: SubscriptionKeySummary): boolean {
  return plan.usageHeardAt === undefined && planStanding(plan);
}

export function keyStanding(status: ProviderKeyStatus): boolean {
  return status === PROVIDER_KEY_STATUS.VERIFIED || status === PROVIDER_KEY_STATUS.UNVERIFIED;
}

export function harnessReady(answer: ProviderKeysAnswer, provider: CredentialProvider): boolean {
  const plans = plansOf(answer, provider);

  return (
    plans.some((plan) => planStanding(plan) && plan.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED) ||
    keysOf(answer, provider).some((key) => keyStanding(key.status))
  );
}

export function anyHarnessReady(answer: ProviderKeysAnswer): boolean {
  return HARNESSES_DRAWN.some((provider) => harnessReady(answer, provider));
}

function limitWords(resetsAt: number | undefined, now: number): string {
  return resetsAt === undefined
    ? CREDENTIAL_WORDS.AT_LIMIT
    : `${CREDENTIAL_WORDS.AT_LIMIT}, ${CREDENTIAL_WORDS.BACK_AT} ${dueText(resetsAt, now)}`;
}

function planLimitWords(plan: SubscriptionKeySummary, now: number): string | undefined {
  if (plan.status !== PROVIDER_KEY_STATUS.LIMIT_REACHED) return undefined;
  const resetsAt = planLimitResetsAt(plan, now);
  const lifted = plan.limitResetsAt !== undefined && resetsAt === undefined;

  return lifted ? undefined : limitWords(resetsAt, now);
}

function tokenWords(plan: SubscriptionKeySummary): string {
  switch (plan.status) {
    case PROVIDER_KEY_STATUS.QUOTA_EXCEEDED:
      return CREDENTIAL_WORDS.TOKEN_QUOTA;
    case PROVIDER_KEY_STATUS.UNREADABLE:
      return CREDENTIAL_WORDS.TOKEN_UNREADABLE;
    case PROVIDER_KEY_STATUS.INELIGIBLE:
      return CREDENTIAL_WORDS.TOKEN_REFUSED_BY_ORG;
    default:
      return CREDENTIAL_WORDS.TOKEN_INVALID;
  }
}

function signInWords(plan: SubscriptionKeySummary): string {
  switch (plan.status) {
    case PROVIDER_KEY_STATUS.UNREADABLE:
      return CREDENTIAL_WORDS.CHATGPT_UNREADABLE;
    case PROVIDER_KEY_STATUS.INELIGIBLE:
      return CREDENTIAL_WORDS.CHATGPT_INELIGIBLE;
    default:
      return CREDENTIAL_WORDS.SIGN_IN_EXPIRED;
  }
}

export interface PlanActs {
  readonly renamed: boolean;
  readonly replace: string | undefined;
  readonly chatGpt: boolean;
}

export const PLAN_ACTS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    renamed: true,
    replace: CREDENTIAL_WORDS.RECONNECT,
    chatGpt: false,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    renamed: false,
    replace: undefined,
    chatGpt: true,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    renamed: true,
    replace: CREDENTIAL_WORDS.RECONNECT,
    chatGpt: false,
  },
} as const satisfies Record<PlanProvider, PlanActs>;

export function planFixAddsKey(provider: PlanProvider, plan: SubscriptionKeySummary): boolean {
  return (
    provider === PROVIDER_KEY_PROVIDER.ANTHROPIC && plan.status === PROVIDER_KEY_STATUS.INELIGIBLE
  );
}

export function planFixWords(provider: PlanProvider, plan: SubscriptionKeySummary): string {
  return provider === PROVIDER_KEY_PROVIDER.OPENAI && plan.status === PROVIDER_KEY_STATUS.INELIGIBLE
    ? CREDENTIAL_WORDS.SIGN_IN_AGAIN
    : CREDENTIAL_WORDS.RECONNECT;
}

function stopAtLabel(percent: number): string {
  return `${String(percent)}%`;
}

function planStopWords(plan: SubscriptionKeySummary, now: number): string | undefined {
  if (plan.stopAtPercent === undefined) return undefined;
  const at = stopAtLabel(plan.stopAtPercent);

  if (!planStopped(plan, now)) return `${CREDENTIAL_WORDS.STOPS_AT} ${at}`;
  const until = planStoppedUntil(plan, now);
  const stopped = `${CREDENTIAL_WORDS.STOPPED_AT} ${at}`;

  return until === undefined
    ? stopped
    : `${stopped}, ${CREDENTIAL_WORDS.BACK_AT} ${dueText(until, now)}`;
}

function planDownWords(provider: PlanProvider, plan: SubscriptionKeySummary): string {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return tokenWords(plan);
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return signInWords(plan);
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return CREDENTIAL_WORDS.SIGN_IN_EXPIRED;
  }
}

export function planProblemWords(
  provider: PlanProvider,
  plan: SubscriptionKeySummary,
  now: number,
): string | undefined {
  return planStanding(plan) ? planLimitWords(plan, now) : planDownWords(provider, plan);
}

export function planLineWords(
  provider: PlanProvider,
  plan: SubscriptionKeySummary,
  now: number,
): string | undefined {
  return (
    planProblemWords(provider, plan, now) ??
    (planStanding(plan) ? planStopWords(plan, now) : undefined)
  );
}

function apiKeyDetail(
  key: Pick<ProviderKeySummary, "label" | "hint" | "baseUrl">,
): string | undefined {
  return (
    key.baseUrl ??
    (key.label === undefined ? undefined : `${CREDENTIAL_WORDS.API_KEY} · ${key.hint}`)
  );
}

export interface Connectable {
  readonly connection: AvailableConnection;
  readonly name: string;
  readonly detail: string | undefined;
}

export function connectableOf(
  answer: Pick<ProviderKeysAnswer, "availableConnections">,
  provider: CredentialProvider,
): readonly Connectable[] {
  const available = (answer.availableConnections ?? []).filter(
    (item) => item.provider === provider,
  );

  const planNames = planNamesOf(
    provider,
    available.filter((item) => item.kind !== PROVIDER_KEY_KIND.API_KEY),
  );

  return available.map((connection) =>
    connection.kind === PROVIDER_KEY_KIND.API_KEY
      ? { connection, name: apiKeyName(connection), detail: apiKeyDetail(connection) }
      : {
          connection,
          name: planNames.get(connection.id) ?? HARNESS_INFO[provider].name,
          detail: undefined,
        },
  );
}

export function connectionOrigin({ sources }: AvailableConnection): string {
  return sources.map((source) => source.workspaceName).join(", ");
}

export function connectionsCopy(
  source: OtherWorkspaceProviders,
  workspaceId: string,
  sourceCredentialId?: string,
): ProviderKeysCopyParams {
  return {
    sourceWorkspaceId: source.workspaceId,
    workspaceId,
    providers: source.providers,
    ...(sourceCredentialId === undefined ? undefined : { sourceCredentialId }),
  };
}

export function connectionCopy(
  { sources, provider, id }: AvailableConnection,
  workspaceId: string,
): ProviderKeysCopyParams {
  return connectionsCopy({ ...sources[0], providers: [provider] }, workspaceId, id);
}

export function copyRefusalWords(
  { providers }: Pick<ProviderKeysCopyParams, "providers">,
  answer: ProviderKeysAnswerView,
): string | undefined {
  if ("failure" in answer) return CREDENTIAL_WORDS.COPY_FAILED;

  return providers.every((provider) => answer.connectedFromSource?.includes(provider))
    ? undefined
    : CREDENTIAL_WORDS.COPY_PARTIAL;
}

export function keyLineWords(
  provider: CredentialProvider,
  key: ProviderKeySummary,
  now: number,
): string | undefined {
  const name = HARNESS_INFO[provider].keyName;

  switch (key.status) {
    case PROVIDER_KEY_STATUS.VERIFIED:
    case PROVIDER_KEY_STATUS.UNVERIFIED:
      return apiKeyDetail(key);
    case PROVIDER_KEY_STATUS.INVALID:
      return provider === PROVIDER_KEY_PROVIDER.CURSOR
        ? CREDENTIAL_WORDS.CURSOR_KEY_REJECTED
        : `${name} rejected this key.`;
    case PROVIDER_KEY_STATUS.LIMIT_REACHED:
      return key.limitResetsAt === undefined
        ? `Out of credit at ${name}.`
        : `${limitWords(key.limitResetsAt, now)}.`;
    case PROVIDER_KEY_STATUS.INELIGIBLE:
      if (provider === PROVIDER_KEY_PROVIDER.GOOGLE) return CREDENTIAL_WORDS.GEMINI_FREE_TIER;

      return provider === PROVIDER_KEY_PROVIDER.CURSOR
        ? CREDENTIAL_WORDS.CURSOR_FREE_PLAN
        : `Out of credit at ${name}.`;
    case PROVIDER_KEY_STATUS.QUOTA_EXCEEDED:
      return `Out of credit at ${name}.`;
    case PROVIDER_KEY_STATUS.UNREADABLE:
      return "This key can no longer be loaded.";
  }
}

export function iosKeyLineWords(
  provider: CredentialProvider,
  key: ProviderKeySummary,
  now: number,
): string | undefined {
  return provider === PROVIDER_KEY_PROVIDER.GOOGLE && key.status === PROVIDER_KEY_STATUS.INELIGIBLE
    ? "This key's Google Cloud project is on the free tier, which can't run this model."
    : keyLineWords(provider, key, now);
}

export function workspaceKeysShown(
  workspace: Workspace,
  keys: readonly ProviderKeySummary[],
): boolean {
  return workspace.personal !== true || keys.length > 0;
}

export function workspaceKeysCaption(workspace: Workspace): string {
  const shared = `Shared with everyone in ${workspace.name}`;

  return managesWorkspace(workspace)
    ? `${shared}. Fallback for coding agents, and used by managers switched to workspace keys.`
    : `${shared}. Managed by workspace admins.`;
}

export function workspaceKeyName(provider: CredentialProvider, key: ProviderKeySummary): string {
  return key.baseUrl === undefined ? HARNESS_INFO[provider].name : apiKeyName(key);
}

export function providersWithoutKey(
  keys: readonly ProviderKeySummary[],
): readonly CredentialProvider[] {
  return HARNESSES_DRAWN.filter((provider) => !keys.some((key) => key.provider === provider));
}

export function keyRejectionWords(
  provider: CredentialProvider,
  rejection: ProviderKeyRejection,
): string {
  const name = HARNESS_INFO[provider].keyName;

  switch (rejection) {
    case PROVIDER_KEY_REJECTION.INVALID:
      return `${name} didn't accept this key. Check it and try again.`;
    case PROVIDER_KEY_REJECTION.WRONG_PROVIDER:
      return `This isn't ${HARNESS_INFO[provider].keyNoun}. Paste it under the agent it's for.`;

    case PROVIDER_KEY_REJECTION.UNREACHABLE:
      return `Couldn't reach ${name} to check this key. Try again.`;
    case PROVIDER_KEY_REJECTION.TOO_MANY_TRIES:
      return "Too many tries in the last hour. Try again later.";
    case PROVIDER_KEY_REJECTION.NEEDS_BILLING:
      return "This key's Google Cloud project is on the free tier, which can't run Gemini 4 Neon. Set up billing for it in AI Studio, then try again.";
    case PROVIDER_KEY_REJECTION.OUT_OF_CREDIT:
      return "This key's Google billing account is out of Prepay credit. Add credits in AI Studio's Billing page, then try again.";
    case PROVIDER_KEY_REJECTION.UNRESTRICTED_KEY:
      return "Google refuses unrestricted keys. In AI Studio's API Keys page, restrict this key to the Gemini API, then try again.";
    case PROVIDER_KEY_REJECTION.LEAKED_KEY:
      return "Google blocked this key as leaked. Create a new key in AI Studio and paste that.";
    case PROVIDER_KEY_REJECTION.NEEDS_VERIFICATION:
      return "Google needs this key's project verified, or its billing paid. Fix it in AI Studio, then try again.";
  }
}

export function iosKeyRejectionWords(
  provider: CredentialProvider,
  rejection: ProviderKeyRejection,
): string {
  switch (rejection) {
    case PROVIDER_KEY_REJECTION.NEEDS_BILLING:
      return "This key's Google Cloud project is on the free tier, which can't run Gemini 4 Neon.";
    case PROVIDER_KEY_REJECTION.OUT_OF_CREDIT:
      return "This key's Google billing account is out of Prepay credit.";
    case PROVIDER_KEY_REJECTION.NEEDS_VERIFICATION:
      return "This key's Google project isn't verified, or its billing is unpaid.";
    default:
      return keyRejectionWords(provider, rejection);
  }
}

export function tokenRejectionWords(rejection: ProviderKeyRejection): string {
  return rejection === PROVIDER_KEY_REJECTION.TOO_MANY_TRIES
    ? "Too many tries in the last hour. Try again later."
    : "That isn't a Claude setup-token. Run claude setup-token and paste what it prints.";
}

export function pastedKeyRejectionWords(
  target: { readonly provider: CredentialProvider; readonly kind: PastedKeyKind },
  problem: {
    readonly reason: PastedKeyRejection;
    readonly detected?: DetectedPastedKey | undefined;
  },
): string {
  if (problem.reason === PASTED_KEY_REJECTION.WRONG_KIND && problem.detected !== undefined) {
    const { detected } = problem;

    if (target.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN) {
      if (detected.provider === PROVIDER_KEY_PROVIDER.ANTHROPIC) {
        return "That's an Anthropic API key, not a Claude setup-token. Paste it under Claude's API key option instead.";
      }

      const other = HARNESS_INFO[detected.provider];

      return `That's ${other.keyNoun}, not a Claude setup-token. Paste it under ${other.name}'s API key option instead.`;
    }

    if (detected.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN) {
      return target.provider === PROVIDER_KEY_PROVIDER.ANTHROPIC
        ? "That's a Claude setup-token, not an Anthropic API key. Connect your Claude plan and paste it there instead."
        : `That's a Claude setup-token, not ${HARNESS_INFO[target.provider].keyNoun}. Connect your Claude plan under Claude and paste it there instead.`;
    }

    const other = HARNESS_INFO[detected.provider];

    return `That's ${other.keyNoun}, not ${HARNESS_INFO[target.provider].keyNoun}. Paste it under ${other.name}'s API key option instead.`;
  }

  return target.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN
    ? tokenRejectionWords(PROVIDER_KEY_REJECTION.INVALID)
    : keyRejectionWords(target.provider, PROVIDER_KEY_REJECTION.INVALID);
}

export const GEMINI_PLAN_LOGIN_WORDS = {
  STARTING: "Starting Google sign in. This may take a few seconds.",
  SIGN_IN: "Sign in with Google",
  CODE: "Code",
  SENDING: "Signing in",
  SIGNING_IN: "Waiting for Gemini to sign in",
  START_FAILED: "Couldn't start Gemini's sign-in. Try again.",
  START_UNSUPPORTED: "Gemini's sign-in can't run on this deployment's sandboxes.",
  WAIT_FAILED: "Couldn't reach Gemini to finish connecting. Try again.",
  CODE_FAILED: "Couldn't send the code. Try again.",
} as const;

export const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

export const CHATGPT_SECURITY_SETTINGS_URL = "https://chatgpt.com/settings/security";

export const CHATGPT_DEVICE_WORDS = {
  NOT_WORKING: "Not working?",
  SETTINGS_SECURITY: "ChatGPT Settings → Security",
  TURN_ON_BEFORE: "Turn on device code authorization for Codex in ",
  TURN_ON_AFTER: ".",
  TURN_ON_HINT:
    "If you don't see this option, ask your workspace admin to enable device code authentication for Codex CLI.",
  CODE: "Code",
  ENTER_CODE_ON: "Enter it on ",
  SIGN_IN_PAGE: "OpenAI's sign-in page",
  CHOOSE_WORKSPACE: "If OpenAI asks for a workspace, select yours.",
  VERIFICATION_PAGE: "Open the verification page",
  WAITING: "Waiting for Codex",
  GETTING_CODE: "Getting a code",
  START_FAILED: "Couldn't reach Codex for a code. Try again.",
  WAIT_FAILED: "Couldn't reach Codex to finish connecting. Try again.",
} as const;

function counted(count: number, one: string, many: string): readonly string[] {
  if (count === 0) return [];

  return [count === 1 ? one : `${String(count)} ${many}`];
}

export function credentialsLine(
  provider: CredentialProvider,
  plans: readonly NamedPlan[],
  keys: readonly Pick<ProviderKeySummary, "label" | "hint" | "baseUrl">[],
): string {
  const [plan] = plans;
  const [key] = keys;

  if (plans.length === 1 && key === undefined && plan !== undefined) {
    return planNamesOf(provider, plans).get(plan.id) ?? PLAN_NAME[provider];
  }

  if (plans.length === 0 && keys.length === 1 && key !== undefined) return apiKeyName(key);
  const endpoints = keys.filter((each) => each.baseUrl !== undefined).length;
  const planName = PLAN_NAME[provider];

  return [
    ...counted(plans.length, planName, `${planName}s`),
    ...counted(keys.length - endpoints, CREDENTIAL_WORDS.API_KEY, "API keys"),
    ...counted(endpoints, CREDENTIAL_WORDS.CUSTOM_ENDPOINT, "custom endpoints"),
  ].join(" · ");
}

function connectedLine(
  provider: CredentialProvider,
  answer: ProviderKeysAnswer,
  now: number,
): string | undefined {
  const plans = plansOf(answer, provider);
  const keys = keysOf(answer, provider);

  if (plans.length + keys.length === 0) return undefined;

  if (harnessReady(answer, provider)) return credentialsLine(provider, plans, keys);

  const problems = [
    ...(keepsPlan(provider) ? plans.map((plan) => planProblemWords(provider, plan, now)) : []),
    ...keys.map((key) => iosKeyLineWords(provider, key, now)),
  ];

  return problems.find((words) => words !== undefined) ?? credentialsLine(provider, plans, keys);
}

export interface ProviderSection {
  readonly heading: ServerSection;
  readonly rows: readonly {
    readonly provider: CredentialProvider;
    readonly line: string | undefined;
  }[];
}

export function providerSections(
  answer: ProviderKeysAnswer,
  now: number,
): readonly ProviderSection[] {
  const rows = HARNESSES_DRAWN.map((provider) => ({
    provider,
    line: connectedLine(provider, answer, now),
  }));

  return [
    { heading: SERVER_SECTION.CONNECTED, rows: rows.filter((row) => row.line !== undefined) },
    { heading: SERVER_SECTION.NOT_CONNECTED, rows: rows.filter((row) => row.line === undefined) },
  ].filter((section) => section.rows.length > 0);
}
