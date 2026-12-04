import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { ConnectionLostProvider, UsageLimitAgent } from "@repo/wire/ui-messages";
import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_PAYER, AGENT_RUNTIME, type AgentPayer, type AgentRuntime } from "./agent-wire.js";
import { HARNESS_SPEC, harnessOfProvider } from "./harness-spec.js";
import { MODEL_PROVIDER, MODEL_SPEED, type ModelProvider, modelSpeedOf } from "./models-wire.js";

export interface RuntimeModelRule {
  readonly provider: ModelProvider | undefined;
  readonly fast: boolean;
  readonly ultrafast: boolean;
  readonly contextWindow: boolean;
  readonly name: string;
  readonly fastRefusal?: string;
  readonly ultrafastRefusal?: string;
}

const ANY_MODEL: RuntimeModelRule = {
  provider: undefined,
  fast: true,
  ultrafast: true,
  contextWindow: true,
  name: "any runtime",
};

const CODEX_ULTRAFAST_REFUSAL = "which runs an Ultrafast version on an OpenAI API key alone";

const PAYER_REFUSALS: Partial<
  Record<Harness, Pick<RuntimeModelRule, "fastRefusal" | "ultrafastRefusal">>
> = {
  [RUNNER_HARNESS.CODEX]: {
    fastRefusal: "which runs a fast version on the Codex plan or an OpenAI API key alone",
    ultrafastRefusal: CODEX_ULTRAFAST_REFUSAL,
  },
};

function nativeModelRule(harness: Harness): RuntimeModelRule {
  const { provider, runs, shortName } = HARNESS_SPEC[harness];

  return { provider, ...runs, name: shortName, ...PAYER_REFUSALS[harness] };
}

const CODEX_FAST: RuntimeModelRule = {
  provider: HARNESS_SPEC[RUNNER_HARNESS.CODEX].provider,
  fast: true,
  ultrafast: false,
  contextWindow: false,
  name: HARNESS_SPEC[RUNNER_HARNESS.CODEX].shortName,
  ultrafastRefusal: CODEX_ULTRAFAST_REFUSAL,
};

const CODEX_ON_API_KEY: RuntimeModelRule = {
  provider: HARNESS_SPEC[RUNNER_HARNESS.CODEX].provider,
  fast: true,
  ultrafast: true,
  contextWindow: false,
  name: HARNESS_SPEC[RUNNER_HARNESS.CODEX].shortName,
};

const NOTICE_DEFAULT_PROVIDER = MODEL_PROVIDER.ANTHROPIC;

export function connectionLostProviderOf(
  provider: ModelProvider | undefined,
): ConnectionLostProvider {
  return HARNESS_SPEC[harnessOfProvider(provider ?? NOTICE_DEFAULT_PROVIDER)].notices.connection;
}

export function usageLimitAgentOf(provider: ModelProvider | undefined): UsageLimitAgent {
  return HARNESS_SPEC[harnessOfProvider(provider ?? NOTICE_DEFAULT_PROVIDER)].notices.limit;
}

export function harnessNameOf(provider: ModelProvider): string {
  return HARNESS_SPEC[harnessOfProvider(provider)].shortName;
}

const CATALOG_ID_SEPARATOR = "/";

const RUNTIME_CHOICE_REFUSAL = {
  PROVIDER: "provider",
  FAST: "fast",
  ULTRAFAST: "ultrafast",
  CONTEXT_WINDOW: "context_window",
} as const;

export type RuntimeChoiceRefusal =
  (typeof RUNTIME_CHOICE_REFUSAL)[keyof typeof RUNTIME_CHOICE_REFUSAL];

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

function providerWord(modelId: string): string {
  const separator = modelId.indexOf(CATALOG_ID_SEPARATOR);

  return separator === -1 ? "" : modelId.slice(0, separator);
}

function runsSpeedOf(rule: RuntimeModelRule, modelId: string): boolean {
  const speed = modelSpeedOf(modelId);

  if (speed === MODEL_SPEED.FAST) return rule.fast;

  if (speed === MODEL_SPEED.ULTRAFAST) return rule.ultrafast;

  return true;
}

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

export function modelsInWorkspace<M extends { readonly provider: string }>(
  models: readonly M[],
  geminiOn: boolean,
): readonly M[] {
  if (geminiOn || !models.some((model) => model.provider === MODEL_PROVIDER.GOOGLE)) {
    return models;
  }

  return models.filter((model) => model.provider !== MODEL_PROVIDER.GOOGLE);
}

export interface SwitchReach {
  readonly permissionMode: AgentPermissionMode | undefined;
  readonly macProviders: readonly string[] | undefined;
  /** The providers the agent's starter pays for; absent, a model's own `credentialMissing` says. */
  readonly paidProviders?: readonly string[] | undefined;
}

function reachesHarness(reach: SwitchReach, harness: Harness): boolean {
  const modes: readonly AgentPermissionMode[] = HARNESS_SPEC[harness].modes;
  const { provider } = HARNESS_SPEC[harness];

  return (
    modes.includes(reach.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS) &&
    (reach.macProviders === undefined || reach.macProviders.includes(provider))
  );
}

function paysOnMac(reach: SwitchReach, provider: string): boolean {
  return reach.macProviders?.some((each) => each === provider) === true;
}

function paidFor(
  reach: SwitchReach,
  model: { readonly provider: string; readonly credentialMissing?: boolean },
): boolean {
  return reach.paidProviders === undefined
    ? model.credentialMissing !== true
    : reach.paidProviders.includes(model.provider);
}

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
    .filter((model) => paidFor(reach, model) || paysOnMac(reach, model.provider));

  return [...own, ...others];
}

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

function providerName(provider: ModelProvider | undefined): string {
  if (provider === MODEL_PROVIDER.ANTHROPIC) return "Claude";

  if (provider === MODEL_PROVIDER.OPENAI) return "GPT";

  if (provider === MODEL_PROVIDER.CURSOR) return "Cursor";

  return "its provider's";
}
