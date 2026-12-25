import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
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
  readonly plan: PlanKind | undefined;
  readonly messageBytes: number | undefined;
  readonly keyName: string;
  readonly onMac: boolean;
  readonly notices: {
    readonly connection: ConnectionLostProvider;
    readonly limit: UsageLimitAgent;
  };
}

const EVERY_MODE = [
  AGENT_PERMISSION_MODE.ASK,
  AGENT_PERMISSION_MODE.AUTO,
  AGENT_PERMISSION_MODE.FULL_ACCESS,
] as const satisfies readonly AgentPermissionMode[];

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
    plan: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    messageBytes: undefined,
    keyName: "Anthropic API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.ANTHROPIC,
      limit: USAGE_LIMIT_AGENT.CLAUDE,
    },
  },
  [RUNNER_HARNESS.CODEX]: {
    name: "Codex",
    shortName: "Codex",
    provider: MODEL_PROVIDER.OPENAI,
    modes: EVERY_MODE,
    goal: GOAL_REACH.PAUSES,
    runs: { fast: false, ultrafast: false, contextWindow: false },
    plan: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    messageBytes: undefined,
    keyName: "OpenAI API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.OPENAI,
      limit: USAGE_LIMIT_AGENT.CODEX,
    },
  },
  [RUNNER_HARNESS.CURSOR]: {
    name: "Cursor",
    shortName: "Cursor",
    provider: MODEL_PROVIDER.CURSOR,
    modes: [AGENT_PERMISSION_MODE.AUTO, AGENT_PERMISSION_MODE.FULL_ACCESS],
    goal: GOAL_REACH.NONE,
    runs: { fast: true, ultrafast: false, contextWindow: true },
    plan: undefined,
    messageBytes: undefined,
    keyName: "Cursor API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.CURSOR,
      limit: USAGE_LIMIT_AGENT.CURSOR,
    },
  },
  [RUNNER_HARNESS.GEMINI]: {
    name: "Gemini",
    shortName: "Gemini",
    provider: MODEL_PROVIDER.GOOGLE,
    modes: EVERY_MODE,
    goal: GOAL_REACH.NONE,
    runs: { fast: false, ultrafast: false, contextWindow: false },
    plan: PROVIDER_KEY_KIND.GEMINI_PLAN,
    messageBytes: AGY_USER_STEP_TOKENS * AGY_BYTES_PER_KEPT_TOKEN,
    keyName: "Gemini API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.GOOGLE,
      limit: USAGE_LIMIT_AGENT.GEMINI,
    },
  },
  [RUNNER_HARNESS.GROK_BUILD]: {
    name: "Grok Build",
    shortName: "Grok Build",
    provider: MODEL_PROVIDER.XAI,
    modes: EVERY_MODE,
    goal: GOAL_REACH.NONE,
    runs: { fast: false, ultrafast: false, contextWindow: false },
    plan: undefined,
    messageBytes: undefined,
    keyName: "xAI API key",
    onMac: false,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.XAI,
      limit: USAGE_LIMIT_AGENT.GROK_BUILD,
    },
  },
} as const satisfies Record<Harness, HarnessSpec>;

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

export function planPayerOf(runtime: AgentRuntime | undefined): AgentPayer | undefined {
  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED
    ? undefined
    : planPayerOfHarness(runtime);
}
