import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import {
  type CatalogModel,
  MODEL_PROVIDER,
  MODEL_SPEED,
  type ModelChoice,
  type ModelProvider,
  type ModelSpeed,
  modelSpeedOf,
  PERSISTENT_EFFORT,
  standardModelIdOf,
  successorChoiceOf,
} from "@repo/features/models-wire";
import {
  FAST_ACCESS,
  type FastAccess,
  type ProviderKeyKind,
} from "@repo/features/provider-key-wire";
import { Context, Data, Effect, Layer, Result, Schema } from "effect";
import { type ModelPricing, RETIRED_MODEL_PRICES, SUPPORTED_MODELS } from "./supported-models.js";

const CATALOG_ID_SEPARATOR = "/";

const CATALOG_VERSION_POINT = ".";
const ANTHROPIC_VERSION_POINT = "-";

const isModelProvider = Schema.is(Schema.Literals(Object.values(MODEL_PROVIDER)));

const RETIRED_MODEL_IDS: ReadonlySet<string> = new Set(
  RETIRED_MODEL_PRICES.map((model) => model.id),
);

export interface PricedTokens {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheWriteTokens?: number;
}

export interface OfferedModel extends CatalogModel {
  readonly contextWindow?: number;
  readonly pricing?: ModelPricing;
  readonly credentials?: readonly ProviderKeyKind[];
}

export interface PricedModel {
  readonly id: string;
  readonly pricing?: ModelPricing;
}

export interface ProviderModel {
  readonly provider: ModelProvider;
  readonly modelId: string;
  readonly speed: ModelSpeed;
}

const MODEL_CHOICE_REFUSAL = {
  UNKNOWN_MODEL: "unknown-model",
  UNKNOWN_EFFORT: "unknown-effort",
  UNRUNNABLE: "unrunnable",
} as const;

export type ModelChoiceRefusal = (typeof MODEL_CHOICE_REFUSAL)[keyof typeof MODEL_CHOICE_REFUSAL];

export class ModelChoiceRefused extends Data.TaggedError("ModelChoiceRefused")<{
  readonly reason: ModelChoiceRefusal;
  readonly offered: readonly OfferedModel[];
  readonly unrunnable?: OfferedModel | undefined;
}> {}

export class ModelCatalog extends Context.Service<
  ModelCatalog,
  {
    readonly read: Effect.Effect<readonly OfferedModel[]>;
  }
>()("ModelCatalog") {}

function splitCatalogId(
  catalogId: string,
): { readonly provider: string; readonly name: string } | undefined {
  const separator = catalogId.indexOf(CATALOG_ID_SEPARATOR);

  if (separator <= 0 || separator === catalogId.length - 1) return undefined;

  return { provider: catalogId.slice(0, separator), name: catalogId.slice(separator + 1) };
}

function providerOf(name: string): ModelProvider | undefined {
  return isModelProvider(name) ? name : undefined;
}

export function tokensCostUsd(pricing: ModelPricing, tokens: PricedTokens): number {
  const cached = Math.min(tokens.cachedInputTokens, tokens.inputTokens);
  const written = Math.min(tokens.cacheWriteTokens ?? 0, tokens.inputTokens - cached);

  return (
    (tokens.inputTokens - cached - written) * pricing.inputUsd +
    cached * (pricing.cachedInputUsd ?? pricing.inputUsd) +
    written * (pricing.cacheWriteUsd ?? pricing.inputUsd) +
    tokens.outputTokens * pricing.outputUsd
  );
}

export function pricedModels(offered: readonly PricedModel[]): readonly PricedModel[] {
  return [...offered, ...RETIRED_MODEL_PRICES];
}

export function modelCatalogOf(models: readonly OfferedModel[]): Layer.Layer<ModelCatalog> {
  return Layer.succeed(ModelCatalog, { read: Effect.succeed(models) });
}

export const modelCatalogLayer: Layer.Layer<ModelCatalog> = modelCatalogOf(SUPPORTED_MODELS);

export interface AccountFastOffer {
  readonly anthropic: FastAccess | undefined;
}

export function offeredToAccount(
  offered: readonly OfferedModel[],
  fast: AccountFastOffer,
): readonly OfferedModel[] {
  if (fast.anthropic !== FAST_ACCESS.NOT_ENABLED) return offered;
  const notEnabled = new Set<string>();
  const kept: OfferedModel[] = [];

  for (const model of offered) {
    if (
      modelSpeedOf(model.id) === MODEL_SPEED.FAST &&
      model.provider === MODEL_PROVIDER.ANTHROPIC
    ) {
      notEnabled.add(standardModelIdOf(model.id));
    } else {
      kept.push(model);
    }
  }

  return kept.map((model) => ({
    ...model,
    ...(notEnabled.has(model.id) ? { fastNotEnabled: true } : undefined),
  }));
}

export function withoutPersistent<Model extends CatalogModel>(
  offered: readonly Model[],
): readonly Model[] {
  return offered.map((model) =>
    model.efforts.includes(PERSISTENT_EFFORT.EFFORT)
      ? { ...model, efforts: model.efforts.filter((effort) => effort !== PERSISTENT_EFFORT.EFFORT) }
      : model,
  );
}

export function offeredForClient<Model extends CatalogModel>(
  offered: readonly Model[],
  apiVersion: number | undefined,
): readonly Model[] {
  return apiVersion !== undefined && apiVersion >= PERSISTENT_EFFORT.API_VERSION
    ? offered
    : withoutPersistent(offered);
}

export function persistentOffRefusal(offered: readonly OfferedModel[]): ModelChoiceRefused {
  return new ModelChoiceRefused({
    reason: MODEL_CHOICE_REFUSAL.UNKNOWN_EFFORT,
    offered: withoutPersistent(offered),
  });
}

export function persistentSettingRefused(choice: ModelChoice | undefined): boolean {
  return (
    choice?.effort === PERSISTENT_EFFORT.EFFORT &&
    SUPPORTED_MODELS.some(
      (model) => model.id === choice.model && model.efforts.includes(PERSISTENT_EFFORT.EFFORT),
    )
  );
}

export function currentChoiceOf(
  catalog: readonly OfferedModel[],
  choice: ModelChoice,
): ModelChoice {
  const named = providerModelOf(choice.model);

  if (
    named === undefined ||
    !RETIRED_MODEL_IDS.has(choice.model) ||
    catalog.some((model) => model.id === choice.model)
  ) {
    return choice;
  }

  return successorChoiceOf(catalog, named.provider, choice) ?? choice;
}

export function validateModelChoice(
  catalog: readonly OfferedModel[],
  choice: ModelChoice,
): Result.Result<ModelChoice, ModelChoiceRefusal> {
  const model = catalog.find((offered) => offered.id === choice.model);

  if (model === undefined) return Result.fail(MODEL_CHOICE_REFUSAL.UNKNOWN_MODEL);

  if (!model.efforts.includes(choice.effort))
    return Result.fail(MODEL_CHOICE_REFUSAL.UNKNOWN_EFFORT);

  const standard =
    choice.contextWindow === CONTEXT_WINDOW.STANDARD && model.contextWindows !== undefined;

  return Result.succeed({
    model: model.id,
    effort: choice.effort,
    ...(standard ? { contextWindow: CONTEXT_WINDOW.STANDARD } : undefined),
  });
}

export function choiceRefusedFor(
  listed: readonly OfferedModel[],
  offered: readonly OfferedModel[],
  choice: ModelChoice,
  reason: ModelChoiceRefusal,
): ModelChoiceRefused {
  const unrunnable =
    reason === MODEL_CHOICE_REFUSAL.UNKNOWN_MODEL
      ? listed.find((model) => model.id === choice.model)
      : undefined;

  return unrunnable === undefined
    ? new ModelChoiceRefused({ reason, offered })
    : new ModelChoiceRefused({ reason: MODEL_CHOICE_REFUSAL.UNRUNNABLE, offered, unrunnable });
}

export function signInRefusalOf(
  listed: readonly OfferedModel[],
  model: string,
  plan: ProviderKeyKind | undefined,
): ModelChoiceRefused | undefined {
  const runsOnSignIn = (each: OfferedModel) =>
    plan === undefined || each.credentials === undefined || each.credentials.includes(plan);

  const asked = listed.find((each) => each.id === model);

  if (asked === undefined || runsOnSignIn(asked)) return undefined;

  return new ModelChoiceRefused({
    reason: MODEL_CHOICE_REFUSAL.UNRUNNABLE,
    offered: listed.filter(runsOnSignIn),
    unrunnable: asked,
  });
}

export function providerModelOf(catalogId: string): ProviderModel | undefined {
  const split = splitCatalogId(catalogId);
  const provider = providerOf(split?.provider ?? "");

  if (split === undefined || provider === undefined) return undefined;
  const name = standardModelIdOf(split.name);

  const modelId =
    provider === MODEL_PROVIDER.ANTHROPIC
      ? name.replaceAll(CATALOG_VERSION_POINT, ANTHROPIC_VERSION_POINT)
      : name;

  return { provider, modelId, speed: modelSpeedOf(split.name) };
}
