import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { LOCAL_AGENT_REFUSAL, type LocalAgentRefusal } from "@repo/wire/agents";
import {
  CONNECTION_LOST_PROVIDER,
  type ConnectionLostProvider,
  USAGE_LIMIT_AGENT,
  type UsageLimitAgent,
} from "@repo/wire/ui-messages";
import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_PAYER, AGENT_RUNTIME, type AgentPayer, type AgentRuntime } from "./agent-wire.js";
import { MODEL_PROVIDER, type ModelProvider } from "./models-wire.js";
import { PROVIDER_KEY_KIND } from "./provider-key-wire.js";

export const GOAL_REACH = {
  NONE: "none",
  SETS: "sets",
  PAUSES: "pauses",
} as const;

export type GoalReach = (typeof GOAL_REACH)[keyof typeof GOAL_REACH];

export const UPFRONT_TOOLS = {
  NONE: "none",
  EVERY: "every",
  LOADED_FIRST: "loaded_first",
  AGY_EAGER: "agy_eager",
} as const;

export type UpfrontTools = (typeof UPFRONT_TOOLS)[keyof typeof UPFRONT_TOOLS];

export const COMPACTS_AT = {
  RESERVE: "reserve",
  SHARE: "share",
} as const;

export type CompactsAt = (typeof COMPACTS_AT)[keyof typeof COMPACTS_AT];

type PlanKind =
  | typeof PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN
  | typeof PROVIDER_KEY_KIND.CHATGPT_OAUTH
  | typeof PROVIDER_KEY_KIND.GEMINI_PLAN;

export interface HarnessSpec {
  readonly name: string;
  readonly shortName: string;
  readonly provider: ModelProvider;
  readonly modes: readonly AgentPermissionMode[];
  readonly goal: GoalReach;
  readonly runs: {
    readonly fast: boolean;
    readonly ultrafast: boolean;
    readonly contextWindow: boolean;
  };
  readonly runsPaidBy: Partial<
    Record<AgentPayer, { readonly fast: true; readonly ultrafast?: true }>
  >;
  readonly speedRefusals:
    | { readonly fastRefusal: string; readonly ultrafastRefusal: string }
    | undefined;
  readonly plan: PlanKind | undefined;
  readonly messageBytes: number | undefined;
  readonly keyName: string;
  readonly onMac: boolean;
  readonly notices: {
    readonly connection: ConnectionLostProvider;
    readonly limit: UsageLimitAgent;
  };
  readonly sessions: {
    readonly onDisk: boolean;
    readonly inPlace: boolean;
    readonly cut: boolean;
  };
  readonly shell: string;
  readonly instructionsGo: string;
  readonly upfrontTools: { readonly ours: UpfrontTools; readonly gateway: boolean };
  readonly compactsAt: CompactsAt;
  readonly takesCompactWindow: boolean;
  readonly flattensTurn: boolean;
  readonly checksPickup: boolean;
  readonly missingOnMac: LocalAgentRefusal;
  readonly planNeedsOrganization: boolean;
  readonly modelNotInPlan: string | undefined;
  readonly keyRule: string | undefined;
}

const EVERY_MODE = [
  AGENT_PERMISSION_MODE.ASK,
  AGENT_PERMISSION_MODE.AUTO,
  AGENT_PERMISSION_MODE.FULL_ACCESS,
] as const satisfies readonly AgentPermissionMode[];

const ANY_SHELL = "your shell";

const BEFORE_FIRST_MESSAGE = "Put before the session's first message, inside <coder_instructions>.";

const AGY_USER_STEP_TOKENS = 64_000;

const AGY_BYTES_PER_KEPT_TOKEN = 3;

export const HARNESS_SPEC = {
  [RUNNER_HARNESS.CLAUDE_CODE]: {
    name: "Claude Code",
    shortName: "Claude",
    provider: MODEL_PROVIDER.ANTHROPIC,
    modes: EVERY_MODE,
    goal: GOAL_REACH.SETS,
    runs: { fast: true, ultrafast: false, contextWindow: false },
    runsPaidBy: {},
    speedRefusals: undefined,
    plan: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    messageBytes: undefined,
    keyName: "Anthropic API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.ANTHROPIC,
      limit: USAGE_LIMIT_AGENT.CLAUDE,
    },
    sessions: { onDisk: true, inPlace: false, cut: true },
    shell: "Bash",
    instructionsGo: "Appended to Claude Code's own system prompt, which isn't shown.",
    upfrontTools: { ours: UPFRONT_TOOLS.LOADED_FIRST, gateway: true },
    compactsAt: COMPACTS_AT.RESERVE,
    takesCompactWindow: true,
    flattensTurn: false,
    checksPickup: false,
    missingOnMac: LOCAL_AGENT_REFUSAL.NO_HARNESS,
    planNeedsOrganization: true,
    modelNotInPlan: undefined,
    keyRule: undefined,
  },
  [RUNNER_HARNESS.CODEX]: {
    name: "Codex",
    shortName: "Codex",
    provider: MODEL_PROVIDER.OPENAI,
    modes: EVERY_MODE,
    goal: GOAL_REACH.PAUSES,
    runs: { fast: false, ultrafast: false, contextWindow: false },
    runsPaidBy: {
      [AGENT_PAYER.API_KEY]: { fast: true, ultrafast: true },
      [AGENT_PAYER.CHATGPT_SUBSCRIPTION]: { fast: true },
    },
    speedRefusals: {
      fastRefusal: "which runs a fast version on the Codex plan or an OpenAI API key alone",
      ultrafastRefusal: "which runs an Ultrafast version on an OpenAI API key alone",
    },
    plan: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    messageBytes: undefined,
    keyName: "OpenAI API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.OPENAI,
      limit: USAGE_LIMIT_AGENT.CODEX,
    },
    sessions: { onDisk: true, inPlace: false, cut: true },
    shell: ANY_SHELL,
    instructionsGo: "Given to Codex as its developer instructions.",
    upfrontTools: { ours: UPFRONT_TOOLS.NONE, gateway: false },
    compactsAt: COMPACTS_AT.SHARE,
    takesCompactWindow: false,
    flattensTurn: false,
    checksPickup: false,
    missingOnMac: LOCAL_AGENT_REFUSAL.CODEX,
    planNeedsOrganization: false,
    modelNotInPlan: undefined,
    keyRule: undefined,
  },
  [RUNNER_HARNESS.CURSOR]: {
    name: "Grok Build",
    shortName: "Grok Build",
    provider: MODEL_PROVIDER.CURSOR,
    modes: [AGENT_PERMISSION_MODE.AUTO, AGENT_PERMISSION_MODE.FULL_ACCESS],
    goal: GOAL_REACH.NONE,
    runs: { fast: true, ultrafast: false, contextWindow: true },
    runsPaidBy: {},
    speedRefusals: undefined,
    plan: undefined,
    messageBytes: undefined,
    keyName: "Grok Build API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.CURSOR,
      limit: USAGE_LIMIT_AGENT.CURSOR,
    },
    sessions: { onDisk: false, inPlace: false, cut: true },
    shell: ANY_SHELL,
    instructionsGo: BEFORE_FIRST_MESSAGE,
    upfrontTools: { ours: UPFRONT_TOOLS.EVERY, gateway: true },
    compactsAt: COMPACTS_AT.SHARE,
    takesCompactWindow: false,
    flattensTurn: true,
    checksPickup: false,
    missingOnMac: LOCAL_AGENT_REFUSAL.CURSOR,
    planNeedsOrganization: false,
    modelNotInPlan: undefined,
    keyRule: "Grok Build takes only a personal User API key on a paid plan",
  },
  [RUNNER_HARNESS.GEMINI]: {
    name: "Gemini",
    shortName: "Gemini",
    provider: MODEL_PROVIDER.GOOGLE,
    modes: EVERY_MODE,
    goal: GOAL_REACH.NONE,
    runs: { fast: false, ultrafast: false, contextWindow: false },
    runsPaidBy: {},
    speedRefusals: undefined,
    plan: PROVIDER_KEY_KIND.GEMINI_PLAN,
    messageBytes: AGY_USER_STEP_TOKENS * AGY_BYTES_PER_KEPT_TOKEN,
    keyName: "Gemini API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.GOOGLE,
      limit: USAGE_LIMIT_AGENT.GEMINI,
    },
    sessions: { onDisk: true, inPlace: true, cut: false },
    shell: ANY_SHELL,
    instructionsGo: BEFORE_FIRST_MESSAGE,
    upfrontTools: { ours: UPFRONT_TOOLS.AGY_EAGER, gateway: false },
    compactsAt: COMPACTS_AT.SHARE,
    takesCompactWindow: false,
    flattensTurn: true,
    checksPickup: true,
    missingOnMac: LOCAL_AGENT_REFUSAL.NO_HARNESS,
    planNeedsOrganization: false,
    modelNotInPlan:
      "the Google plan or key this agent runs on doesn't include its model; choose another model",
    keyRule: undefined,
  },
} as const satisfies Record<Harness, HarnessSpec>;

export const DEFAULT_HARNESS = RUNNER_HARNESS.CLAUDE_CODE;

export const TRANSCRIPT_HARNESS = RUNNER_HARNESS.CLAUDE_CODE;

const HARNESSES = Object.values(RUNNER_HARNESS);

const PROVIDER_HARNESS: ReadonlyMap<ModelProvider, Harness> = new Map(
  HARNESSES.map((harness) => [HARNESS_SPEC[harness].provider, harness]),
);

const PLAN_PAYER = {
  [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN]: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  [PROVIDER_KEY_KIND.CHATGPT_OAUTH]: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  [PROVIDER_KEY_KIND.GEMINI_PLAN]: AGENT_PAYER.GEMINI_SUBSCRIPTION,
} as const satisfies Record<PlanKind, AgentPayer>;

export function harnessOfProvider(provider: ModelProvider): Harness {
  const harness = PROVIDER_HARNESS.get(provider);

  if (harness === undefined) throw new Error(`No harness runs ${provider}'s models`);

  return harness;
}

export function planPayerOfHarness(harness: Harness): AgentPayer {
  const { plan } = HARNESS_SPEC[harness];

  return plan === undefined ? AGENT_PAYER.API_KEY : PLAN_PAYER[plan];
}

export function providerOfRuntime(runtime: AgentRuntime | undefined): ModelProvider | undefined {
  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED
    ? undefined
    : HARNESS_SPEC[runtime].provider;
}

export function planPayerOf(runtime: AgentRuntime | undefined): AgentPayer | undefined {
  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED
    ? undefined
    : planPayerOfHarness(runtime);
}
