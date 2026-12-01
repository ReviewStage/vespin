/**
 * agent-runtime-models.ts -- the models, fast versions, and context windows a coding agent may move to, by the runtime it runs on: the one rule the model chip, `list_models`, `update_agent`, and the agent's PATCH all read.
 *
 * An agent on a provider's own harness runs that provider's models alone,
 * through the harness's own CLI, and no choice of context window, since the CLI manages its context
 * itself: Claude Code takes Claude models, a fast version among them, which
 * it runs as the base model with its own fast mode on; Codex takes GPT
 * models, a fast version among them where the account's ChatGPT plan or
 * OpenAI API key pays, which it runs as the base model on its `fast` service
 * tier, and an Ultrafast version only where its OpenAI API key pays, on its
 * `ultrafast` tier, since OpenAI offers Ultrafast on few plans; on a Mac's
 * own sign-in, whatever it is signed in with, it runs neither. Cursor takes
 * Cursor's models, a fast version among them where the model has one,
 * which it runs as the model with Cursor's `fast` parameter on, and a choice
 * of context window where the model lists two, which it runs as Cursor's
 * `context` parameter. A harness's
 * rule is read off its `HARNESS_SPEC` row, Codex's on the plan
 * (`CODEX_FAST`) and on an API key (`CODEX_ON_API_KEY`) its own; no runtime, or
 * the retired one, offers everything (`ANY_MODEL`).
 * Start is not narrowed here: it offers every model, and what it starts on
 * decides the runtime (`agent-runtime-choice.ts`). Where the agent's
 * workspace has the harness switch on, the chip offers every other
 * harness's models the account pays for beside them (`switchModels`), a pick
 * of one moving the agent to that harness. What a workspace offers at all,
 * to Start and to the chip alike, is narrowed first by `modelsInWorkspace`:
 * Gemini's models only where the workspace has `EXPERIMENT.GEMINI` on.
 */

import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { ConnectionLostProvider, UsageLimitAgent } from "@repo/wire/ui-messages";
import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_PAYER, AGENT_RUNTIME, type AgentPayer, type AgentRuntime } from "./agent-wire.js";
import { HARNESS_SPEC, harnessOfProvider } from "./harness-spec.js";
import { MODEL_PROVIDER, MODEL_SPEED, type ModelProvider, modelSpeedOf } from "./models-wire.js";

/** What a runtime lets an agent move to. */
export interface RuntimeModelRule {
  /** The one provider whose models it runs; none for any. */
  readonly provider: ModelProvider | undefined;
  /** Whether it runs a model's fast version. */
  readonly fast: boolean;
  /** Whether it runs a model's Ultrafast version. */
  readonly ultrafast: boolean;
  /** Whether it takes a choice of context window. */
  readonly contextWindow: boolean;
  /** How a refusal names it. */
  readonly name: string;
  /** What a refusal of a fast version says of it, where a fast version runs on another payer of the same runtime. */
  readonly fastRefusal?: string;
  /** What a refusal of an Ultrafast version says of it, where one runs on another payer of the same runtime. */
  readonly ultrafastRefusal?: string;
}

/**
 * The rule where no harness narrows the choice: everything the catalog
 * offers, as a Start's list reads before what it starts on decides the
 * runtime. It refuses nothing, so a refusal never says its name.
 */
const ANY_MODEL: RuntimeModelRule = {
  provider: undefined,
  fast: true,
  ultrafast: true,
  contextWindow: true,
  name: "any runtime",
};

/** What a refusal of an Ultrafast version says of Codex, which runs one on an OpenAI API key alone. */
const CODEX_ULTRAFAST_REFUSAL = "which runs an Ultrafast version on an OpenAI API key alone";

/**
 * What a refusal of a version says of a harness that runs it on another of
 * its payers: Codex's, whose plan or API key runs what its other payers do
 * not. Every other harness's refusal says the harness runs none.
 */
const PAYER_REFUSALS: Partial<
  Record<Harness, Pick<RuntimeModelRule, "fastRefusal" | "ultrafastRefusal">>
> = {
  [RUNNER_HARNESS.CODEX]: {
    fastRefusal: "which runs a fast version on the Codex plan or an OpenAI API key alone",
    ultrafastRefusal: CODEX_ULTRAFAST_REFUSAL,
  },
};

/** A native harness's rule, read off its `HARNESS_SPEC` row. */
function nativeModelRule(harness: Harness): RuntimeModelRule {
  const { provider, runs, shortName } = HARNESS_SPEC[harness];

  return { provider, ...runs, name: shortName, ...PAYER_REFUSALS[harness] };
}

/** Codex where the account's ChatGPT plan pays: a GPT model's fast version runs on its `fast` service tier, and no Ultrafast version. */
const CODEX_FAST: RuntimeModelRule = {
  provider: HARNESS_SPEC[RUNNER_HARNESS.CODEX].provider,
  fast: true,
  ultrafast: false,
  contextWindow: false,
  name: HARNESS_SPEC[RUNNER_HARNESS.CODEX].shortName,
  ultrafastRefusal: CODEX_ULTRAFAST_REFUSAL,
};

/** Codex where the account's OpenAI API key pays: a GPT model's fast version runs on its `fast` service tier, and its Ultrafast version on its `ultrafast` one. */
const CODEX_ON_API_KEY: RuntimeModelRule = {
  provider: HARNESS_SPEC[RUNNER_HARNESS.CODEX].provider,
  fast: true,
  ultrafast: true,
  contextWindow: false,
  name: HARNESS_SPEC[RUNNER_HARNESS.CODEX].shortName,
};

/** The provider a notice names where the model is not known: Anthropic, as every turn's was before the notice named one. */
const NOTICE_DEFAULT_PROVIDER = MODEL_PROVIDER.ANTHROPIC;

/** The provider a lost connection's notice names, by the provider of the turn's model: Anthropic where the model is not known, as every turn's was before the notice named one. */
export function connectionLostProviderOf(
  provider: ModelProvider | undefined,
): ConnectionLostProvider {
  return HARNESS_SPEC[harnessOfProvider(provider ?? NOTICE_DEFAULT_PROVIDER)].notices.connection;
}

/** The harness a usage limit's notice names, by the provider of the agent's model: Claude where the model is not known. */
export function usageLimitAgentOf(provider: ModelProvider | undefined): UsageLimitAgent {
  return HARNESS_SPEC[harnessOfProvider(provider ?? NOTICE_DEFAULT_PROVIDER)].notices.limit;
}

/** The harness Settings › Agents names the row of the provider's credentials by: Claude for Anthropic's, Codex for OpenAI's, Cursor for Cursor's. */
export function harnessNameOf(provider: ModelProvider): string {
  return HARNESS_SPEC[harnessOfProvider(provider)].shortName;
}

/** What separates a catalog id's provider from its model. */
const CATALOG_ID_SEPARATOR = "/";

/** Why a change was refused for the runtime the agent runs on. */
const RUNTIME_CHOICE_REFUSAL = {
  PROVIDER: "provider",
  FAST: "fast",
  ULTRAFAST: "ultrafast",
  CONTEXT_WINDOW: "context_window",
} as const;

export type RuntimeChoiceRefusal =
  (typeof RUNTIME_CHOICE_REFUSAL)[keyof typeof RUNTIME_CHOICE_REFUSAL];

/** The rule of the runtime and payer given; `ANY_MODEL` for no runtime, or one that is no native harness. */
export function runtimeModelRule(
  runtime: AgentRuntime | undefined,
  payer?: AgentPayer | null | undefined,
): RuntimeModelRule {
  if (runtime === AGENT_RUNTIME.CODEX && payer === AGENT_PAYER.API_KEY) return CODEX_ON_API_KEY;

  if (runtime === AGENT_RUNTIME.CODEX && payer === AGENT_PAYER.CHATGPT_SUBSCRIPTION) {
    return CODEX_FAST;
  }

  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED
    ? ANY_MODEL
    : nativeModelRule(runtime);
}

/** The provider word a catalog id begins with: `anthropic` of `anthropic/claude-opus-5.5`. */
function providerWord(modelId: string): string {
  const separator = modelId.indexOf(CATALOG_ID_SEPARATOR);

  return separator === -1 ? "" : modelId.slice(0, separator);
}

/** Whether the rule runs the version of its model a catalog id names, by its speed. */
function runsSpeedOf(rule: RuntimeModelRule, modelId: string): boolean {
  const speed = modelSpeedOf(modelId);

  if (speed === MODEL_SPEED.FAST) return rule.fast;

  if (speed === MODEL_SPEED.ULTRAFAST) return rule.ultrafast;

  return true;
}

/**
 * The models an agent on the runtime may move to, of those offered: its
 * provider's alone, no fast or Ultrafast version where it runs none, and no context
 * windows where it takes no choice of them, so a menu drawn from the list
 * offers neither. `ANY_MODEL`'s list is the one given, untouched.
 */
export function runtimeModels<
  M extends {
    readonly id: string;
    readonly provider: string;
    readonly contextWindows?: unknown;
    readonly fastNotEnabled?: boolean;
  },
>(
  models: readonly M[],
  runtime: AgentRuntime | undefined,
  payer?: AgentPayer | null | undefined,
): readonly M[] {
  const rule = runtimeModelRule(runtime, payer);

  if (rule === ANY_MODEL) return models;

  return models
    .filter((model) => rule.provider === undefined || model.provider === rule.provider)
    .flatMap((model) => {
      if (!runsSpeedOf(rule, model.id)) return [];
      const { contextWindows: _windows, fastNotEnabled: _fast, ...rest } = model;

      const kept = {
        ...rest,
        ...(rule.contextWindow && model.contextWindows !== undefined
          ? { contextWindows: model.contextWindows }
          : undefined),
        ...(rule.fast && model.fastNotEnabled !== undefined
          ? { fastNotEnabled: model.fastNotEnabled }
          : undefined),
      };

      // SAFETY: only the two optional keys are left out, which `M` holds as optional.
      return [kept as M];
    });
}

/**
 * The models a member is offered in one workspace, to start an agent on or
 * move one to: Gemini's only where the workspace has Gemini on
 * (`EXPERIMENT.GEMINI`), since the service lists them to a member where any
 * workspace of theirs does, Gemini's key being the member's own. The same
 * array where nothing is left out.
 */
export function modelsInWorkspace<M extends { readonly provider: string }>(
  models: readonly M[],
  geminiOn: boolean,
): readonly M[] {
  if (geminiOn || !models.some((model) => model.provider === MODEL_PROVIDER.GOOGLE)) {
    return models;
  }

  return models.filter((model) => model.provider !== MODEL_PROVIDER.GOOGLE);
}

/**
 * What decides which other harnesses an agent may move to, as the service
 * refuses a switch (`switch.ts`): the agent's permission mode, absent for
 * Full access, which the harness must take, since a switch never widens it;
 * and, for an agent on a Mac, the providers that Mac runs a harness of, none
 * for an agent in the cloud.
 */
export interface SwitchReach {
  readonly permissionMode: AgentPermissionMode | undefined;
  readonly macProviders: readonly ModelProvider[] | undefined;
}

/** Whether an agent within `reach` may move to the harness: it takes the agent's mode, and the agent's Mac, where it runs on one, runs it. */
function reachesHarness(reach: SwitchReach, harness: Harness): boolean {
  const modes: readonly AgentPermissionMode[] = HARNESS_SPEC[harness].modes;
  const { provider } = HARNESS_SPEC[harness];

  return (
    modes.includes(reach.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS) &&
    (reach.macProviders === undefined || reach.macProviders.includes(provider))
  );
}

/** Whether the agent's Mac runs a harness of the provider, which then runs on that Mac's own sign-in whatever of the account's pays, as a Start on it does (`modelsRunOn`). */
function paysOnMac(reach: SwitchReach, provider: string): boolean {
  return reach.macProviders?.some((each) => each === provider) === true;
}

/**
 * The models an agent on the runtime may move to where its workspace has
 * the harness switch on (`EXPERIMENT.HARNESS_SWITCH`): its own harness's as
 * `runtimeModels` offers them, and beside them every other harness's within
 * the agent's reach (`SwitchReach`) that the account, or the agent's Mac, can pay for, each as
 * that harness runs it on no payer in particular, since a pick of one moves
 * the agent to that harness. No runtime, or the retired
 * one, offers what `runtimeModels` does, since it has no harness to move
 * from.
 */
export function switchModels<
  M extends {
    readonly id: string;
    readonly provider: string;
    readonly contextWindows?: unknown;
    readonly fastNotEnabled?: boolean;
    readonly credentialMissing?: boolean;
  },
>(
  models: readonly M[],
  runtime: AgentRuntime | undefined,
  reach: SwitchReach,
  payer?: AgentPayer | null | undefined,
): readonly M[] {
  const own = runtimeModels(models, runtime, payer);

  if (runtime === undefined || runtime === AGENT_RUNTIME.RETIRED) return own;

  const others = Object.values(RUNNER_HARNESS)
    .filter((harness) => harness !== runtime && reachesHarness(reach, harness))
    .flatMap((harness) => runtimeModels(models, harness))
    .filter((model) => model.credentialMissing !== true || paysOnMac(reach, model.provider));

  return [...own, ...others];
}

/**
 * Why the runtime refuses a change to the choice given, or nothing where it
 * takes it: another provider's model, a fast or Ultrafast version, or a context window
 * named at all, the long one included, since the harness takes no choice.
 */
export function runtimeChoiceRefusal(
  runtime: AgentRuntime | undefined,
  choice: { readonly model: string; readonly contextWindow?: string | undefined },
  payer?: AgentPayer | null | undefined,
): RuntimeChoiceRefusal | undefined {
  const rule = runtimeModelRule(runtime, payer);

  if (rule.provider !== undefined && providerWord(choice.model) !== rule.provider) {
    return RUNTIME_CHOICE_REFUSAL.PROVIDER;
  }

  if (!runsSpeedOf(rule, choice.model)) {
    return modelSpeedOf(choice.model) === MODEL_SPEED.ULTRAFAST
      ? RUNTIME_CHOICE_REFUSAL.ULTRAFAST
      : RUNTIME_CHOICE_REFUSAL.FAST;
  }

  if (!rule.contextWindow && choice.contextWindow !== undefined) {
    return RUNTIME_CHOICE_REFUSAL.CONTEXT_WINDOW;
  }

  return undefined;
}

/** A runtime's refusal in words a model or a member acts on. */
export function runtimeChoiceRefusalWords(
  runtime: AgentRuntime | undefined,
  refusal: RuntimeChoiceRefusal,
): string {
  const rule = runtimeModelRule(runtime);

  switch (refusal) {
    case RUNTIME_CHOICE_REFUSAL.PROVIDER:
      return `that agent runs on ${rule.name}, which runs ${providerName(rule.provider)} models alone; choose one of those, or start a new agent on another model.`;
    case RUNTIME_CHOICE_REFUSAL.FAST:
      return `that agent runs on ${rule.name}, ${rule.fastRefusal ?? "which runs no fast version of a model"}; choose the model itself.`;
    case RUNTIME_CHOICE_REFUSAL.ULTRAFAST:
      return `that agent runs on ${rule.name}, ${rule.ultrafastRefusal ?? "which runs no Ultrafast version of a model"}; choose the model itself.`;
    case RUNTIME_CHOICE_REFUSAL.CONTEXT_WINDOW:
      return `that agent runs on ${rule.name}, which manages its own context; leave contextWindow out.`;
  }
}

/** A provider as a refusal names its models. */
function providerName(provider: ModelProvider | undefined): string {
  if (provider === MODEL_PROVIDER.ANTHROPIC) return "Claude";

  if (provider === MODEL_PROVIDER.OPENAI) return "GPT";

  if (provider === MODEL_PROVIDER.CURSOR) return "Cursor";

  return "its provider's";
}
