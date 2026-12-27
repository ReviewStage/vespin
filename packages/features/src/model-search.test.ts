import { expect, it } from "vitest";
import { modelSearchRows, speedRead, unlistedModel } from "./model-search.js";
import {
  type CatalogModel,
  MODEL_PROVIDER,
  MODEL_SPEED,
  type ModelProvider,
} from "./models-wire.js";

function model(id: string, provider: ModelProvider, featured = false): CatalogModel {
  return { id, name: id, provider, efforts: ["medium"], ...(featured ? { featured } : undefined) };
}

const OPUS = model("anthropic/claude-opus-5.6", MODEL_PROVIDER.ANTHROPIC, true);
const NEW_OPUS = model("anthropic/claude-opus-7", MODEL_PROVIDER.ANTHROPIC);
const HAIKU = model("anthropic/claude-haiku-5.5", MODEL_PROVIDER.ANTHROPIC);
const NEON = model("google/gemini-4-neon", MODEL_PROVIDER.GOOGLE, true);
const CARBON = model("google/gemini-4-carbon", MODEL_PROVIDER.GOOGLE);
const HYDROGEN = model("google/gemini-4-hydrogen", MODEL_PROVIDER.GOOGLE);

const unsearched = (models: readonly CatalogModel[], chosen?: string) =>
  modelSearchRows(models, chosen)
    .filter((row) => !row.searchOnly)
    .map((row) => row.model.id);

it("only featured models and the chosen one stand before a search, a newer unfeatured one behind it", () => {
  const models = [OPUS, HAIKU, NEON, CARBON, NEW_OPUS];

  expect(unsearched(models)).toEqual([OPUS.id, NEON.id]);
  expect(unsearched(models, HAIKU.id)).toEqual([OPUS.id, HAIKU.id, NEON.id]);
});

it("a provider whose featured models are not offered still shows its leading one", () => {
  expect(unsearched([OPUS, CARBON, HYDROGEN])).toEqual([OPUS.id, HYDROGEN.id]);
});

it("a saved model the list does not hold is still named, and a listed one is left to the list", () => {
  expect(unlistedModel([OPUS], "cursor/composer-2.5")).toEqual({
    id: "cursor/composer-2.5",
    label: "Composer 2.5",
    provider: MODEL_PROVIDER.CURSOR,
  });
  expect(unlistedModel([OPUS], "newmaker/swift-3")).toEqual({
    id: "newmaker/swift-3",
    label: "Swift 3",
    provider: undefined,
  });
  expect(unlistedModel([OPUS], OPUS.id)).toBeUndefined();
});

it("a model with no fast version has no speed to draw, and one whose fast version isn't enabled says so", () => {
  const fast = model(`${OPUS.id}-fast`, MODEL_PROVIDER.ANTHROPIC);

  expect(speedRead([OPUS, HAIKU, fast], HAIKU.id)).toBeUndefined();
  expect(speedRead([OPUS], "cursor/composer-2.5")).toBeUndefined();
  expect(speedRead([OPUS, fast], fast.id)).toMatchObject({ speed: MODEL_SPEED.FAST });
  expect(speedRead([{ ...OPUS, fastNotEnabled: true }], OPUS.id)).toEqual({
    resting: "Fast isn't enabled for this key's Anthropic organization",
  });
});
