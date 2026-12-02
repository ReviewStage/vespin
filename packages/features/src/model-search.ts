// model-search.ts -- the models a picker lists and how a search finds them: the catalog folded to its base models in the menus' order, each with the speeds it runs at and a stored id read back as its base and speed, the newest of each family until something is searched, and each matched by its name, its catalog name, or its provider.
//
// Shared by every model picker, so a search finds the same models on every
// client: the panel's model menu and Settings › Agents' (through `@repo/ui`'s
// searchable menu), and the iOS app's model sheet.

import { CATALOG_ID_SEPARATOR, modelLabel } from "./model-label.js";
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

/** What a picker says in its list's place where a search matches no model. */
export const MODELS_NO_MATCH = "No models match";

/** What a picker's search field prompts. */
export const MODELS_SEARCH_PROMPT = "Search models";

/** The first run of digits and points in a model's own name, which is its version: `claude-opus-5.5` is 5.5, `gpt-6-astra` is 6. */
const MODEL_VERSION = /\d+(?:\.\d+)*/u;

/** A word of a model's own name that is its version whole: `5.5` in `claude-opus-5.5`. */
const VERSION_WORD = /^\d+(?:\.\d+)*$/u;

/** What separates the words of a model's own name. */
const NAME_WORD_SEPARATOR = "-";

/** The providers in the order the menus group them. */
const PROVIDER_ORDER: readonly string[] = Object.values(MODEL_PROVIDER);

/**
 * The model families the menus lead with, in the order they list them,
 * Anthropic's, then OpenAI's, then Cursor's, then Google's: the newest of each is listed before
 * anything is searched, and every other version only once something is. A
 * new version needs nothing here; a new family is one word.
 */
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

/** A model as the menus offer it: the base model, and its fast and Ultrafast versions where the catalog lists each beside it. */
export interface OfferedModel {
  readonly model: CatalogModel;
  readonly fast: CatalogModel | undefined;
  readonly ultrafast: CatalogModel | undefined;
}

/** A base model as a picker lists it: its name as the menus draw it, the words a search also finds it by, and whether it is listed only once something is searched. */
export interface ModelSearchRow {
  readonly model: CatalogModel;
  readonly label: string;
  readonly terms: readonly string[];
  readonly searchOnly: boolean;
}

/** A model a picker draws, as far as its search reads it. */
export interface SearchableModel {
  readonly label: string;
  readonly provider: ModelProvider;
  readonly terms?: readonly string[] | undefined;
  readonly searchOnly?: boolean | undefined;
}

/** A model's own name, past its provider: `claude-opus-5.5` of `anthropic/claude-opus-5.5`. */
function ownName(modelId: string): string {
  const separator = modelId.indexOf(CATALOG_ID_SEPARATOR);

  return separator === -1 ? modelId : modelId.slice(separator + 1);
}

/** The version's numbers, most significant first; none for a name that carries no version. */
function modelVersion(modelId: string): number[] {
  const found = MODEL_VERSION.exec(ownName(modelId))?.[0];

  return found === undefined ? [] : found.split(".").map(Number);
}

/** Which of two versions is the newer: positive where `a` is, with a missing part counted as 0, so 5.1 is newer than 5. */
function compareVersions(a: readonly number[], b: readonly number[]): number {
  for (let part = 0; part < Math.max(a.length, b.length); part += 1) {
    const difference = (a[part] ?? 0) - (b[part] ?? 0);

    if (difference !== 0) return difference;
  }

  return 0;
}

/** The id a fast or Ultrafast version's id is a version of, or nothing for an id without a speed's suffix. */
function baseIdOf(id: string): string | undefined {
  return modelSpeedOf(id) === MODEL_SPEED.STANDARD ? undefined : standardModelIdOf(id);
}

/** Whether the id is the fast or Ultrafast version of a model the catalog offers. */
function isSpeedVersion(id: string, ids: ReadonlySet<string>): boolean {
  const base = baseIdOf(id);

  return base !== undefined && ids.has(base);
}

/**
 * Where a model's family stands in `LEAD_FAMILIES`: the last word of its
 * own name, its version and any speed's suffix aside, so `claude-opus-5.5` is
 * Opus and `gpt-6-astra` Astra, while `gpt-6-astra-mini` is no lead family's
 * and stands after them all.
 */
function familyRank(modelId: string): number {
  const name = ownName(baseIdOf(modelId) ?? modelId);
  const words = name.split(NAME_WORD_SEPARATOR).filter((word) => !VERSION_WORD.test(word));
  const rank = LEAD_FAMILIES.indexOf(words.at(-1) ?? "");

  return rank === -1 ? LEAD_FAMILIES.length : rank;
}

/**
 * The models as the menus list them: grouped by provider, Anthropic's first,
 * within each by family in `LEAD_FAMILIES`' order and the rest after, and
 * within a family the newest version first, so a catalog that lists forty
 * models leads with the ones worth starting on. The catalog carries no
 * release date, so the version in the id stands for one; models of one
 * version keep the catalog's own order between them.
 */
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

/**
 * The catalog folded to its base models, each with its fast and Ultrafast
 * versions, in the menus' order. The signal is the id: a model whose id is
 * another offered model's with a speed's suffix is that model's version at
 * that speed, and is not listed on its own. Neither the name's "(Fast)" nor
 * the catalog's `fast` tag would do: the tag sits on the base and the fast
 * version alike, the wire carries no tags in any case, and a name is
 * display text. A suffixed id with no base beside it is a model of its own.
 */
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

/** The base model a catalog id is, or is a version of, with its versions; none for an id the catalog does not offer. */
function offeredModelOf(
  models: readonly CatalogModel[],
  modelId: string,
): OfferedModel | undefined {
  return offeredModels(models).find(
    (each) =>
      each.model.id === modelId || each.fast?.id === modelId || each.ultrafast?.id === modelId,
  );
}

/** The model's version at the speed given, where the catalog lists one beside it: the base itself at standard speed. */
function versionAt(offered: OfferedModel, speed: ModelSpeed): CatalogModel | undefined {
  if (speed === MODEL_SPEED.FAST) return offered.fast;

  if (speed === MODEL_SPEED.ULTRAFAST) return offered.ultrafast;

  return offered.model;
}

/** The speeds a model offers, slowest first: standard, and fast and Ultrafast where the catalog lists each. */
export function speedsOf(offered: OfferedModel): readonly ModelSpeed[] {
  return Object.values(MODEL_SPEED).filter((speed) => versionAt(offered, speed) !== undefined);
}

/** The catalog id a base and a speed name: the version at that speed where the model has one, else the base's, at standard speed. */
export function choiceModelId(offered: OfferedModel, speed: ModelSpeed): string {
  return (versionAt(offered, speed) ?? offered.model).id;
}

/** A stored id as a picker draws it: the base model's id, and the speed it named. */
export interface ModelChoiceRead {
  readonly base: string;
  readonly speed: ModelSpeed;
}

/**
 * A stored id read against the catalog: the base model it is a version of
 * and its speed, or, for an id the catalog folds under no base (a suffixed
 * id with no base beside it, or one the catalog no longer offers), the id
 * itself at standard speed.
 */
export function readModelChoice(models: readonly CatalogModel[], modelId: string): ModelChoiceRead {
  const offered = offeredModelOf(models, modelId);

  if (offered === undefined) return { base: modelId, speed: MODEL_SPEED.STANDARD };
  const speed = modelId === offered.model.id ? MODEL_SPEED.STANDARD : modelSpeedOf(modelId);

  return { base: offered.model.id, speed };
}

/** The catalog id a pick of a base model names: its version at the speed `running` runs at where it has one, else the base's own, as the panel's menu keeps the speed across a pick. */
export function pickedModelId(
  models: readonly CatalogModel[],
  base: string,
  running: string | undefined,
): string {
  const offered = offeredModels(models).find((each) => each.model.id === base);

  if (offered === undefined || running === undefined) return base;

  return choiceModelId(offered, readModelChoice(models, running).speed);
}

/** A choice's speeds as a picker offers them: the speeds its base model runs at, slowest first, the one it runs at now, and the catalog id each names. */
export interface SpeedOffer {
  readonly speeds: readonly ModelSpeed[];
  readonly speed: ModelSpeed;
  readonly idAt: (speed: ModelSpeed) => string;
}

/** The speeds a stored id's model offers (`speedsOf`), or none where it runs at one speed alone, so a picker offers no Fast or Speed for it. */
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

/** What the Fast row says where the service withholds the model's fast version because Anthropic never granted the organization of the key the account's agents run on fast mode. */
const FAST_NOT_ENABLED_NOTE = "Fast isn't enabled for this key's Anthropic organization";

/** Why the Fast row rests for the base model chosen, or nothing where its fast version is offered: withheld because the key's organization was never granted fast mode, or none listed. */
export function fastRestingNote(
  baseId: string,
  offered: OfferedModel | undefined,
  models: readonly CatalogModel[],
): string | undefined {
  if (offered?.fast !== undefined) return undefined;

  if (offered?.model.fastNotEnabled === true) return FAST_NOT_ENABLED_NOTE;

  return `No fast version of ${modelLabel(baseId, models)}`;
}

/** A model's speed row as every picker reads it: its speeds to pick among (`speedOffer`), or why Fast rests where it runs at one speed alone. */
type SpeedRead = SpeedOffer | { readonly resting: string };

/**
 * A stored id's speed row, as the panel's menu draws it: the speeds its
 * model runs at where there is more than one, else Fast grayed out with why
 * (`fastRestingNote`); none before the catalog is read, as the menu stands
 * no foot rows before it, so Fast never rests on a model not yet read.
 */
export function speedRead(models: readonly CatalogModel[], modelId: string): SpeedRead | undefined {
  if (models.length === 0) return undefined;
  const offer = speedOffer(models, modelId);

  if (offer !== undefined) return offer;

  const resting = fastRestingNote(
    readModelChoice(models, modelId).base,
    offeredModelOf(models, modelId),
    models,
  );

  return resting === undefined ? undefined : { resting };
}

/**
 * The base models a menu lists before anything is searched: the newest of
 * each lead family the catalog offers, every Cursor model, and the one
 * chosen, which stays on screen however old; every model where the catalog
 * offers no lead family, so the list is never empty for want of a search.
 * Note that Cursor's are listed whole, because they are the account's own
 * list as its Cursor key reads it, families of every provider among them,
 * which a lead family of Anthropic's or OpenAI's would otherwise hide.
 */
export function unsearchedModels(
  models: readonly CatalogModel[],
  chosen: string | undefined,
): ReadonlySet<string> {
  const offered = offeredModels(models).map((each) => each.model);
  const cursor = offered.filter((model) => model.provider === MODEL_PROVIDER.CURSOR);
  const others = offered.filter((model) => model.provider !== MODEL_PROVIDER.CURSOR);
  const leads = new Map<number, string>();

  for (const { id } of others) {
    const family = familyRank(id);

    if (family < LEAD_FAMILIES.length && !leads.has(family)) leads.set(family, id);
  }

  const listed = leads.size === 0 ? others.map((model) => model.id) : [...leads.values()];

  return new Set([
    ...listed,
    ...cursor.map((model) => model.id),
    ...(chosen === undefined ? [] : [chosen]),
  ]);
}

/**
 * The base models a picker lists, in the menus' order, each found by its
 * name, its catalog name, or its provider, so "claude" still finds the
 * names that no longer say it; before a search only the newest of each
 * family and the chosen one, by its base's id (`unsearchedModels`).
 */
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

/**
 * The models that answer a query, ranked as the panel's model menu ranks
 * them (`rankedBySearch`) and kept together under their harness, the
 * harnesses in the order of their best model, as a picker that heads each
 * harness's models draws them; for no query, every model not kept for a
 * search, in the order given.
 */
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
    keywords: model.terms,
  })).map(({ model }) => model);
}
