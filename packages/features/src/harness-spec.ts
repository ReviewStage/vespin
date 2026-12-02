/**
 * harness-spec.ts -- what every client and the service know of each harness an agent runs on: one row per harness, which every table of facts about a harness reads.
 *
 * A harness's name, the provider whose models it runs, the permission modes
 * it takes, what it does with a goal, the model versions it runs, its plan,
 * its key, and what a turn's notices call it are one row of `HARNESS_SPEC`,
 * so a new harness states them once, and the compiler names the row it has
 * yet to fill in. Tables that hold art or flows (its marks, its plan's
 * sign-in) stay tables of their own keyed by `Harness`. The row holds only
 * facts a client or the service reads.
 */

import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import {
  CONNECTION_LOST_PROVIDER,
  type ConnectionLostProvider,
  USAGE_LIMIT_AGENT,
  type UsageLimitAgent,
} from "@repo/wire/ui-messages";
import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_PAYER, type AgentPayer } from "./agent-wire.js";
import { MODEL_PROVIDER, type ModelProvider } from "./models-wire.js";
import { PROVIDER_KEY_KIND } from "./provider-key-wire.js";

/** What an agent's harness does with a goal: keeps none, sets and clears one (Claude Code's `/goal`), or pauses and resumes it too (Codex's thread goal). */
export const GOAL_REACH = {
  NONE: "none",
  SETS: "sets",
  PAUSES: "pauses",
} as const;

export type GoalReach = (typeof GOAL_REACH)[keyof typeof GOAL_REACH];

/** The subscription a harness may run on beside API keys: Claude's setup-token, Codex's ChatGPT sign-in, or `agy`'s Google sign-in. */
type PlanKind =
  | typeof PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN
  | typeof PROVIDER_KEY_KIND.CHATGPT_OAUTH
  | typeof PROVIDER_KEY_KIND.GEMINI_PLAN;

/** What every client and the service know of a harness. */
export interface HarnessSpec {
  /** "Claude Code": logs, failure words, admin. */
  readonly name: string;
  /** "Claude": the Settings row, the model chip's group, refusals. */
  readonly shortName: string;
  /** Whose models it runs. One harness per provider, so a model's provider picks its harness. */
  readonly provider: ModelProvider;
  /** The permission modes it takes, in menu order. */
  readonly modes: readonly AgentPermissionMode[];
  /** What `/goal` does on it. */
  readonly goal: GoalReach;
  /** The model versions it runs; Codex's payer overrides stay in `runtimeModelRule`. */
  readonly runs: {
    /** Whether it runs a model's fast version. */
    readonly fast: boolean;
    /** Whether it runs a model's Ultrafast version. */
    readonly ultrafast: boolean;
    /** Whether it takes a choice of context window. */
    readonly contextWindow: boolean;
  };
  /** The subscription it may run on beside API keys; none for a key-only harness (Cursor). */
  readonly plan: PlanKind | undefined;
  /** "Anthropic API key": the member's own key for its provider, by name. */
  readonly keyName: string;
  /** Whether a member's Mac runs it. */
  readonly onMac: boolean;
  /** What a turn's notices call it: the provider a lost connection was to, and the harness whose usage limit was reached. */
  readonly notices: {
    readonly connection: ConnectionLostProvider;
    readonly limit: UsageLimitAgent;
  };
}

/**
 * Every mode, the most asking first and Full access last, as the menus offer
 * them. Claude Code and Codex each ask in their own terms, so they take them
 * all, as Gemini's Antigravity does over ACP; Cursor takes Auto, as its own
 * Auto-review, but never Ask, since its SDK has no one to ask.
 */
const EVERY_MODE = [
  AGENT_PERMISSION_MODE.ASK,
  AGENT_PERMISSION_MODE.AUTO,
  AGENT_PERMISSION_MODE.FULL_ACCESS,
] as const satisfies readonly AgentPermissionMode[];

/** Each harness, by its id. */
export const HARNESS_SPEC = {
  [RUNNER_HARNESS.CLAUDE_CODE]: {
    name: "Claude Code",
    shortName: "Claude",
    provider: MODEL_PROVIDER.ANTHROPIC,
    modes: EVERY_MODE,
    goal: GOAL_REACH.SETS,
    runs: { fast: true, ultrafast: false, contextWindow: false },
    plan: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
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
    keyName: "Cursor API key",
    onMac: true,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.CURSOR,
      limit: USAGE_LIMIT_AGENT.CURSOR,
    },
  },
  // Note that Gemini stands behind `EXPERIMENT.GEMINI` while it is built, and its Mac comes with the Mac's runner.
  [RUNNER_HARNESS.GEMINI]: {
    name: "Gemini",
    shortName: "Gemini",
    provider: MODEL_PROVIDER.GOOGLE,
    modes: EVERY_MODE,
    goal: GOAL_REACH.NONE,
    runs: { fast: false, ultrafast: false, contextWindow: false },
    plan: PROVIDER_KEY_KIND.GEMINI_PLAN,
    keyName: "Gemini API key",
    onMac: false,
    notices: {
      connection: CONNECTION_LOST_PROVIDER.GOOGLE,
      limit: USAGE_LIMIT_AGENT.GEMINI,
    },
  },
} as const satisfies Record<Harness, HarnessSpec>;

/** Every harness, in the table's order. */
const HARNESSES = Object.values(RUNNER_HARNESS);

/** The harness each provider's models run on, read off the table. */
const PROVIDER_HARNESS: ReadonlyMap<ModelProvider, Harness> = new Map(
  HARNESSES.map((harness) => [HARNESS_SPEC[harness].provider, harness]),
);

/** The payer each plan is recorded as, as an agent's row stores it. */
const PLAN_PAYER = {
  [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN]: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  [PROVIDER_KEY_KIND.CHATGPT_OAUTH]: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  [PROVIDER_KEY_KIND.GEMINI_PLAN]: AGENT_PAYER.GEMINI_SUBSCRIPTION,
} as const satisfies Record<PlanKind, AgentPayer>;

/** The harness a provider's models run on, whoever pays: a model's provider decides an agent's harness. */
export function harnessOfProvider(provider: ModelProvider): Harness {
  const harness = PROVIDER_HARNESS.get(provider);

  // Note that every provider has its row, as `HARNESS_SPEC`'s providers are `MODEL_PROVIDER`'s.
  if (harness === undefined) throw new Error(`No harness runs ${provider}'s models`);

  return harness;
}

/** What pays for an agent on the harness where nothing else says: its plan, or for a key-only harness, which runs on its API key alone, that key. */
export function planPayerOfHarness(harness: Harness): AgentPayer {
  const { plan } = HARNESS_SPEC[harness];

  return plan === undefined ? AGENT_PAYER.API_KEY : PLAN_PAYER[plan];
}
