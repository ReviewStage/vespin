import {
  MODEL_PROVIDER,
  type ModelChoice,
  type ModelProvider,
  modelChoiceSchema,
} from "@repo/wire/agents";
import type { CatalogModel, MacOffer, TeammateMac } from "@repo/wire/models";
import { Schema as EffectSchema } from "effect";

export { MODEL_PROVIDER, type ModelProvider, modelProviderSchema } from "@repo/wire/agents";

export {
  type CatalogModel,
  type ContextWindows,
  type MacOffer,
  type ModelsAnswer,
  modelsAnswerSchema,
  type TeammateMac,
} from "@repo/wire/models";

export { type ModelChoice, modelChoiceSchema };

export const NO_EFFORT = "default";

export const PERSISTENT_EFFORT = { EFFORT: "persistent" } as const;

const DEFAULT_EFFORT = "medium";

export const AGENT_FALLBACK_CHOICE = {
  [MODEL_PROVIDER.ANTHROPIC]: { model: "anthropic/claude-opus-5.6", effort: DEFAULT_EFFORT },
  [MODEL_PROVIDER.OPENAI]: { model: "openai/gpt-6.2-sol", effort: DEFAULT_EFFORT },
  [MODEL_PROVIDER.CURSOR]: { model: "cursor/composer-2.5", effort: NO_EFFORT },
  [MODEL_PROVIDER.GOOGLE]: { model: "google/gemini-4-neon", effort: DEFAULT_EFFORT },
} as const satisfies Record<ModelProvider, ModelChoice>;

export const AGENT_DEFAULT_CHOICE = AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.ANTHROPIC];

const PROVIDER_RANK = {
  [MODEL_PROVIDER.ANTHROPIC]: 0,
  [MODEL_PROVIDER.OPENAI]: 1,
  [MODEL_PROVIDER.GOOGLE]: 2,
  [MODEL_PROVIDER.CURSOR]: 3,
} as const satisfies Record<ModelProvider, number>;

export const MODEL_PROVIDERS: readonly ModelProvider[] = Object.values(MODEL_PROVIDER).toSorted(
  (a, b) => PROVIDER_RANK[a] - PROVIDER_RANK[b],
);

export function connectedDefaultChoice(
  connected: (provider: ModelProvider) => boolean,
): ModelChoice {
  const provider = MODEL_PROVIDERS.find(connected);

  return provider === undefined ? AGENT_DEFAULT_CHOICE : AGENT_FALLBACK_CHOICE[provider];
}

export const MODEL_SPEED = {
  STANDARD: "standard",
  FAST: "fast",
  ULTRAFAST: "ultrafast",
} as const;

export type ModelSpeed = (typeof MODEL_SPEED)[keyof typeof MODEL_SPEED];

export const MODEL_SPEED_SUFFIX = {
  [MODEL_SPEED.FAST]: "-fast",
  [MODEL_SPEED.ULTRAFAST]: "-ultrafast",
} as const satisfies Record<Exclude<ModelSpeed, typeof MODEL_SPEED.STANDARD>, string>;

export function modelSpeedOf(catalogId: string): ModelSpeed {
  if (catalogId.endsWith(MODEL_SPEED_SUFFIX[MODEL_SPEED.ULTRAFAST])) return MODEL_SPEED.ULTRAFAST;

  if (catalogId.endsWith(MODEL_SPEED_SUFFIX[MODEL_SPEED.FAST])) return MODEL_SPEED.FAST;

  return MODEL_SPEED.STANDARD;
}

export function standardModelIdOf(catalogId: string): string {
  const speed = modelSpeedOf(catalogId);

  return speed === MODEL_SPEED.STANDARD
    ? catalogId
    : catalogId.slice(0, -MODEL_SPEED_SUFFIX[speed].length);
}

export function pickableMacs(macs: readonly MacOffer[]): readonly MacOffer[] {
  return macs.filter((mac) => mac.paused !== true);
}

export function macsIn(
  macs: readonly MacOffer[],
  teammates: readonly TeammateMac[] | undefined,
  workspaceId: string | undefined,
): readonly MacOffer[] {
  const theirs =
    teammates === undefined || workspaceId === undefined
      ? []
      : teammates.filter((mac) => mac.workspaceIds.includes(workspaceId));

  return theirs.length === 0 ? macs : [...macs, ...theirs];
}

export const agentDefaultWriteSchema = EffectSchema.Struct({
  agent: modelChoiceSchema,
});

export function agentFallbackChoice(
  models: readonly (SuccessorModel & Pick<CatalogModel, "credentialMissing">)[],
): ModelChoice {
  const runnable = models.filter((model) => model.credentialMissing !== true);

  return defaultChoiceIn(
    runnable,
    connectedDefaultChoice((provider) =>
      runnable.some(
        (model) => model.provider === provider && modelSpeedOf(model.id) === MODEL_SPEED.STANDARD,
      ),
    ),
  );
}

const FAMILY_SEPARATOR = "-";
const VERSION_WORD = /\d/;
const PROVIDER_SEPARATOR = "/";

type SuccessorModel = Pick<CatalogModel, "id" | "provider" | "efforts">;

function familyOf(catalogId: string): string {
  const id = standardModelIdOf(catalogId);
  const name = id.slice(id.indexOf(PROVIDER_SEPARATOR) + 1);

  return name
    .split(FAMILY_SEPARATOR)
    .slice(1)
    .filter((word) => !VERSION_WORD.test(word))
    .join(FAMILY_SEPARATOR);
}

function successorOf<Model extends SuccessorModel>(
  models: readonly Model[],
  provider: ModelProvider,
  family: string,
): Model | undefined {
  const standard = models.filter(
    (model) => model.provider === provider && modelSpeedOf(model.id) === MODEL_SPEED.STANDARD,
  );

  const fallback = AGENT_FALLBACK_CHOICE[provider].model;
  const kin = family === "" ? undefined : standard.find((model) => familyOf(model.id) === family);

  return kin ?? standard.find((model) => model.id === fallback) ?? standard[0];
}

export function successorChoiceOf(
  models: readonly SuccessorModel[],
  provider: ModelProvider,
  choice: ModelChoice,
): ModelChoice | undefined {
  const successor = successorOf(models, provider, familyOf(choice.model));

  if (successor === undefined) return undefined;
  const speed = modelSpeedOf(choice.model);

  const model =
    models.find(
      (listed) =>
        standardModelIdOf(listed.id) === successor.id && modelSpeedOf(listed.id) === speed,
    ) ?? successor;

  const fallbackEffort = AGENT_FALLBACK_CHOICE[provider].effort;

  const effort = model.efforts.includes(choice.effort)
    ? choice.effort
    : model.efforts.includes(fallbackEffort)
      ? fallbackEffort
      : (model.efforts.at(-1) ?? choice.effort);

  return { ...choice, model: model.id, effort };
}

export function defaultChoiceIn(
  models: readonly SuccessorModel[],
  stored: ModelChoice,
): ModelChoice {
  if (models.some((model) => model.id === stored.model)) return stored;
  const prefix = stored.model.slice(0, Math.max(0, stored.model.indexOf(PROVIDER_SEPARATOR)));
  const provider = Object.values(MODEL_PROVIDER).find((each) => each === prefix);

  return provider === undefined ? stored : (successorChoiceOf(models, provider, stored) ?? stored);
}
