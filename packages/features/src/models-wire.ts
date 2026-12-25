import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "@repo/wire";
import { choiceTextSchema, type ModelChoice, modelChoiceSchema } from "@repo/wire/agents";
import { Schema as EffectSchema } from "effect";
import {
  DEVICE_KIND,
  DEVICE_PLATFORM,
  DEVICE_SETUP,
  DEVICE_SETUP_FAILURE_MAX_CHARS,
} from "./device-agent-wire.js";
import { countedNumber, wireUuidSchema } from "./service-wire.js";

export { type ModelChoice, modelChoiceSchema };

export const MODEL_PROVIDER = {
  ANTHROPIC: "anthropic",
  OPENAI: "openai",
  CURSOR: "cursor",
  GOOGLE: "google",
  XAI: "xai",
} as const;

export type ModelProvider = (typeof MODEL_PROVIDER)[keyof typeof MODEL_PROVIDER];

export const XAI_API_VERSION = 38;

export const NO_EFFORT = "default";

export const PERSISTENT_EFFORT = { EFFORT: "persistent", API_VERSION: 29 } as const;

const DEFAULT_EFFORT = "medium";

export const AGENT_FALLBACK_CHOICE = {
  [MODEL_PROVIDER.ANTHROPIC]: { model: "anthropic/claude-opus-5.6", effort: DEFAULT_EFFORT },
  [MODEL_PROVIDER.OPENAI]: { model: "openai/gpt-6.2-sol", effort: DEFAULT_EFFORT },
  [MODEL_PROVIDER.CURSOR]: { model: "cursor/composer-2.5", effort: NO_EFFORT },
  [MODEL_PROVIDER.GOOGLE]: { model: "google/gemini-4-neon", effort: DEFAULT_EFFORT },
  [MODEL_PROVIDER.XAI]: { model: "xai/grok-4.6", effort: DEFAULT_EFFORT },
} as const satisfies Record<ModelProvider, ModelChoice>;

export const AGENT_DEFAULT_CHOICE = AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.ANTHROPIC];

const PROVIDER_RANK = {
  [MODEL_PROVIDER.ANTHROPIC]: 0,
  [MODEL_PROVIDER.OPENAI]: 1,
  [MODEL_PROVIDER.GOOGLE]: 2,
  [MODEL_PROVIDER.CURSOR]: 3,
  [MODEL_PROVIDER.XAI]: 4,
} as const satisfies Record<ModelProvider, number>;

const EVERY_PROVIDER: readonly ModelProvider[] = Object.values(MODEL_PROVIDER).toSorted(
  (a, b) => PROVIDER_RANK[a] - PROVIDER_RANK[b],
);

export const MODEL_PROVIDERS: readonly ModelProvider[] = EVERY_PROVIDER.filter(
  (provider) => provider !== MODEL_PROVIDER.XAI,
);

export function offeredProviders(grokBuild: boolean): readonly ModelProvider[] {
  return grokBuild ? EVERY_PROVIDER : MODEL_PROVIDERS;
}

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

export const modelProviderSchema = EffectSchema.Literals(Object.values(MODEL_PROVIDER));

const contextWindowsSchema = EffectSchema.Struct({
  standardTokens: countedNumber,
  longTokens: countedNumber,
  longInputPriceFactor: EffectSchema.optionalKey(countedNumber),
  longOutputPriceFactor: EffectSchema.optionalKey(countedNumber),
});

export type ContextWindows = typeof contextWindowsSchema.Type;

const catalogModelSchema = EffectSchema.Struct({
  id: choiceTextSchema,
  name: EffectSchema.String,
  provider: itemKind(EffectSchema.Literals(Object.values(MODEL_PROVIDER))),
  efforts: EffectSchema.Array(choiceTextSchema).check(EffectSchema.isMinLength(1)),
  defaultEffort: EffectSchema.optionalKey(choiceTextSchema),
  contextWindows: EffectSchema.optionalKey(contextWindowsSchema),
  fastNotEnabled: EffectSchema.optionalKey(EffectSchema.Boolean),
  credentialMissing: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type CatalogModel = typeof catalogModelSchema.Type;

const macOfferSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  name: EffectSchema.String,
  providers: arrayReadingKnown(modelProviderSchema),
  kind: optionalReadingUnknown(EffectSchema.Literals(Object.values(DEVICE_KIND))),
  platform: optionalReadingUnknown(EffectSchema.Literals(Object.values(DEVICE_PLATFORM))),
  seenAt: EffectSchema.optionalKey(countedNumber),
  setup: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(DEVICE_SETUP), DEVICE_SETUP.PREPARING),
  ),
  setupFailure: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(DEVICE_SETUP_FAILURE_MAX_CHARS)),
  ),
  machineId: EffectSchema.optionalKey(EffectSchema.String),
  model: EffectSchema.optionalKey(EffectSchema.String),
  paused: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  owner: EffectSchema.optionalKey(
    EffectSchema.Struct({ userId: EffectSchema.String, name: EffectSchema.String }),
  ),
});

export type MacOffer = typeof macOfferSchema.Type;

const teammateMacSchema = EffectSchema.Struct({
  ...macOfferSchema.fields,
  workspaceIds: arrayReadingKnown(EffectSchema.String),
});

export type TeammateMac = typeof teammateMacSchema.Type;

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

export const modelsAnswerSchema = EffectSchema.Struct({
  models: arrayReadingKnown(catalogModelSchema),
  macs: EffectSchema.optionalKey(EffectSchema.Array(macOfferSchema)),
  teammateMacs: EffectSchema.optionalKey(arrayReadingKnown(teammateMacSchema)),
});

export type ModelsAnswer = typeof modelsAnswerSchema.Type;

export const agentDefaultWriteSchema = EffectSchema.Struct({
  agent: modelChoiceSchema,
});

export function agentFallbackChoice(
  models: readonly Pick<CatalogModel, "id" | "credentialMissing">[],
): ModelChoice {
  return connectedDefaultChoice((provider) =>
    models.some(
      (model) =>
        model.id === AGENT_FALLBACK_CHOICE[provider].model && model.credentialMissing !== true,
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

  return kin ?? standard.find((model) => model.id === fallback);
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
