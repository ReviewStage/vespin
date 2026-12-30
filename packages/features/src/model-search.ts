import { harnessNameOf } from "./agent-runtime-models.js";
import { CATALOG_ID_SEPARATOR, modelLabel, providerOf } from "./model-label.js";
import {
  type CatalogModel,
  MODEL_PROVIDER,
  MODEL_SPEED,
  type ModelProvider,
  type ModelSpeed,
  modelSpeedOf,
  standardModelIdOf,
} from "./models-wire.js";
import { rankedBySearch } from "./search-score.js";

export const MODELS_NO_MATCH = "No models match";

export const MODELS_SEARCH_PROMPT = "Search models";

export const MORE_MODELS_LABEL = "More models";

const MODEL_VERSION = /\d+(?:\.\d+)*/u;

const VERSION_WORD = /^\d+(?:\.\d+)*$/u;

const NAME_WORD_SEPARATOR = "-";

const PROVIDER_ORDER: readonly string[] = Object.values(MODEL_PROVIDER);

const LEAD_FAMILIES: readonly string[] = [
  "opus",
  "fable",
  "sonnet",
  "haiku",
  "astra",
  "sol",
  "luna",
  "terra",
  "composer",
  "auto",
  "grok",
  "neon",
  "hydrogen",
  "carbon",
];

export interface OfferedModel {
  readonly model: CatalogModel;
  readonly fast: CatalogModel | undefined;
  readonly ultrafast: CatalogModel | undefined;
}

export interface ModelSearchRow {
  readonly model: CatalogModel;
  readonly label: string;
  readonly terms: readonly string[];
  readonly searchOnly: boolean;
}

export interface SearchableModel {
  readonly id: string;
  readonly label: string;
  readonly provider: ModelProvider;
  readonly terms?: readonly string[] | undefined;
  readonly searchOnly?: boolean | undefined;
}

function ownName(modelId: string): string {
  const separator = modelId.indexOf(CATALOG_ID_SEPARATOR);

  return separator === -1 ? modelId : modelId.slice(separator + 1);
}

function modelVersion(modelId: string): number[] {
  const found = MODEL_VERSION.exec(ownName(modelId))?.[0];

  return found === undefined ? [] : found.split(".").map(Number);
}

function compareVersions(a: readonly number[], b: readonly number[]): number {
  for (let part = 0; part < Math.max(a.length, b.length); part += 1) {
    const difference = (a[part] ?? 0) - (b[part] ?? 0);

    if (difference !== 0) return difference;
  }

  return 0;
}

function baseIdOf(id: string): string | undefined {
  return modelSpeedOf(id) === MODEL_SPEED.STANDARD ? undefined : standardModelIdOf(id);
}

function isSpeedVersion(id: string, ids: ReadonlySet<string>): boolean {
  const base = baseIdOf(id);

  return base !== undefined && ids.has(base);
}

function familyRank(modelId: string): number {
  const name = ownName(baseIdOf(modelId) ?? modelId);
  const words = name.split(NAME_WORD_SEPARATOR).filter((word) => !VERSION_WORD.test(word));
  const rank = LEAD_FAMILIES.indexOf(words.at(-1) ?? "");

  return rank === -1 ? LEAD_FAMILIES.length : rank;
}

function orderedModels(models: readonly CatalogModel[]): readonly CatalogModel[] {
  return models
    .map((model, index) => ({
      model,
      index,
      family: familyRank(model.id),
      version: modelVersion(model.id),
    }))
    .sort(
      (a, b) =>
        PROVIDER_ORDER.indexOf(a.model.provider) - PROVIDER_ORDER.indexOf(b.model.provider) ||
        a.family - b.family ||
        compareVersions(b.version, a.version) ||
        a.index - b.index,
    )
    .map((each) => each.model);
}

export function offeredModels(models: readonly CatalogModel[]): readonly OfferedModel[] {
  const ids = new Set(models.map((model) => model.id));
  const versionsOf = new Map<string, Map<ModelSpeed, CatalogModel>>();

  for (const model of models) {
    const base = baseIdOf(model.id);

    if (base === undefined || !ids.has(base)) continue;
    const versions = versionsOf.get(base) ?? new Map<ModelSpeed, CatalogModel>();
    versions.set(modelSpeedOf(model.id), model);
    versionsOf.set(base, versions);
  }

  return orderedModels(models)
    .filter((model) => !isSpeedVersion(model.id, ids))
    .map((model) => ({
      model,
      fast: versionsOf.get(model.id)?.get(MODEL_SPEED.FAST),
      ultrafast: versionsOf.get(model.id)?.get(MODEL_SPEED.ULTRAFAST),
    }));
}

function offeredModelOf(
  models: readonly CatalogModel[],
  modelId: string,
): OfferedModel | undefined {
  return offeredModels(models).find(
    (each) =>
      each.model.id === modelId || each.fast?.id === modelId || each.ultrafast?.id === modelId,
  );
}

function versionAt(offered: OfferedModel, speed: ModelSpeed): CatalogModel | undefined {
  if (speed === MODEL_SPEED.FAST) return offered.fast;

  if (speed === MODEL_SPEED.ULTRAFAST) return offered.ultrafast;

  return offered.model;
}

export function speedsOf(offered: OfferedModel): readonly ModelSpeed[] {
  return Object.values(MODEL_SPEED).filter((speed) => versionAt(offered, speed) !== undefined);
}

export function choiceModelId(offered: OfferedModel, speed: ModelSpeed): string {
  return (versionAt(offered, speed) ?? offered.model).id;
}

export interface ModelChoiceRead {
  readonly base: string;
  readonly speed: ModelSpeed;
}

export function readModelChoice(models: readonly CatalogModel[], modelId: string): ModelChoiceRead {
  const offered = offeredModelOf(models, modelId);

  if (offered === undefined) return { base: modelId, speed: MODEL_SPEED.STANDARD };
  const speed = modelId === offered.model.id ? MODEL_SPEED.STANDARD : modelSpeedOf(modelId);

  return { base: offered.model.id, speed };
}

export function pickedModelId(
  models: readonly CatalogModel[],
  base: string,
  running: string | undefined,
): string {
  const offered = offeredModels(models).find((each) => each.model.id === base);

  if (offered === undefined || running === undefined) return base;

  return choiceModelId(offered, readModelChoice(models, running).speed);
}

export interface SpeedOffer {
  readonly speeds: readonly ModelSpeed[];
  readonly speed: ModelSpeed;
  readonly idAt: (speed: ModelSpeed) => string;
}

export function speedOffer(
  models: readonly CatalogModel[],
  modelId: string,
): SpeedOffer | undefined {
  const offered = offeredModelOf(models, modelId);

  if (offered === undefined) return undefined;
  const speeds = speedsOf(offered);

  if (speeds.length < 2) return undefined;

  return {
    speeds,
    speed: readModelChoice(models, modelId).speed,
    idAt: (speed) => choiceModelId(offered, speed),
  };
}

const FAST_NOT_ENABLED_NOTE = "Fast isn't enabled for this key's Anthropic organization";

export function fastRestingNote(offered: OfferedModel | undefined): string | undefined {
  return offered?.fast === undefined && offered?.model.fastNotEnabled === true
    ? FAST_NOT_ENABLED_NOTE
    : undefined;
}

type SpeedRead = SpeedOffer | { readonly resting: string };

export function speedRead(models: readonly CatalogModel[], modelId: string): SpeedRead | undefined {
  const offer = speedOffer(models, modelId);

  if (offer !== undefined) return offer;

  const resting = fastRestingNote(offeredModelOf(models, modelId));

  return resting === undefined ? undefined : { resting };
}

export function unsearchedModels(
  models: readonly CatalogModel[],
  chosen: string | undefined,
): ReadonlySet<string> {
  const offered = offeredModels(models).map((each) => each.model);
  const featured = offered.filter((model) => model.featured === true);
  const led = new Set(featured.map((model) => model.provider));
  const listed = [...featured];

  for (const model of offered) {
    if (led.has(model.provider)) continue;
    led.add(model.provider);
    listed.push(model);
  }

  return new Set([...listed.map((model) => model.id), ...(chosen === undefined ? [] : [chosen])]);
}

export interface UnlistedModel {
  readonly id: string;
  readonly label: string;
  readonly provider: ModelProvider | undefined;
}

export function unlistedModel(
  models: readonly CatalogModel[],
  saved: string,
): UnlistedModel | undefined {
  const { base } = readModelChoice(models, saved);

  return offeredModels(models).some(({ model }) => model.id === base)
    ? undefined
    : { id: base, label: modelLabel(base, models), provider: providerOf(base) };
}

export function modelSearchRows(
  models: readonly CatalogModel[],
  chosen: string | undefined,
): readonly ModelSearchRow[] {
  const unsearched = unsearchedModels(models, chosen);

  return offeredModels(models).map(({ model }) => ({
    model,
    label: modelLabel(model.id, models),
    terms: [model.name, model.provider],
    searchOnly: !unsearched.has(model.id),
  }));
}

export function matchingModels<Model extends SearchableModel>(
  models: readonly Model[],
  query: string,
): readonly Model[] {
  const rows = models.map((model) => ({
    model,
    section: model.provider,
    searchOnly: model.searchOnly,
  }));

  return rankedBySearch(rows, query, ({ model }) => ({
    label: model.label,
    keywords: [harnessNameOf(model.provider), model.id, ...(model.terms ?? [])],
  })).map(({ model }) => model);
}

export interface ProviderModels<Row> {
  readonly provider: ModelProvider;
  readonly models: readonly Row[];
}

export function modelsByProvider<Row extends SearchableModel>(
  models: readonly Row[],
): readonly ProviderModels<Row>[] {
  const groups = new Map<ModelProvider, Row[]>();

  for (const model of models) {
    const group = groups.get(model.provider);

    if (group === undefined) groups.set(model.provider, [model]);
    else group.push(model);
  }

  return [...groups].map(([provider, found]) => ({ provider, models: found }));
}

export function moreModels<Row extends SearchableModel>(
  models: readonly Row[],
): readonly ProviderModels<Row>[] {
  return models.some((model) => model.searchOnly === true) ? modelsByProvider(models) : [];
}
