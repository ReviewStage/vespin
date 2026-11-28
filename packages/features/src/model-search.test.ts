import assert from "node:assert/strict";
import { test } from "vitest";
import { matchingModels, modelSearchRows, unsearchedModels } from "./model-search.js";
import { MODEL_PROVIDER, type ModelProvider } from "./models-wire.js";

/**
 * The models every picker lists and how its search finds them, the panel's
 * menu and the iOS app's sheet alike: the newest of each family before a
 * search, and a search by name, catalog name, or provider that keeps each
 * harness's models together.
 */

function model(id: string, name: string, provider: ModelProvider) {
  return { id, name, provider, efforts: ["high"] };
}

const MODELS = [
  model("anthropic/claude-opus-5.5", "Claude Opus 5.5", MODEL_PROVIDER.ANTHROPIC),
  model("anthropic/claude-opus-5", "Claude Opus 5", MODEL_PROVIDER.ANTHROPIC),
  model("anthropic/claude-sonnet-5", "Claude Sonnet 5", MODEL_PROVIDER.ANTHROPIC),
  model("openai/gpt-6.1-sol", "GPT-6.1 Sol", MODEL_PROVIDER.OPENAI),
  model("cursor/composer-2.5", "Composer 2.5", MODEL_PROVIDER.CURSOR),
  model("cursor/claude-opus-5.5", "Claude Opus 5.5", MODEL_PROVIDER.CURSOR),
  model("cursor/gemini-3-pro", "Gemini 3 Pro", MODEL_PROVIDER.CURSOR),
  model("cursor/grok-4.7-max", "Grok 4.7 Max", MODEL_PROVIDER.CURSOR),
];

/** The rows a picker draws, as the iOS sheet hands them on: each model's id, name, and harness. */
function rows(chosen: string | undefined) {
  return modelSearchRows(MODELS, chosen).map((row) => ({
    id: row.model.id,
    label: row.label,
    provider: row.model.provider,
    terms: row.terms,
    searchOnly: row.searchOnly,
  }));
}

function ids(found: readonly { readonly id: string }[]) {
  return found.map((each) => each.id);
}

test("before a search, each lead family shows its newest model alone, and Cursor's list shows whole", () => {
  assert.deepEqual([...unsearchedModels(MODELS, undefined)].sort(), [
    "anthropic/claude-opus-5.5",
    "anthropic/claude-sonnet-5",
    "cursor/claude-opus-5.5",
    "cursor/composer-2.5",
    "cursor/gemini-3-pro",
    "cursor/grok-4.7-max",
    "openai/gpt-6.1-sol",
  ]);
  // The one chosen stays listed however old.
  assert.ok(
    ids(matchingModels(rows("anthropic/claude-opus-5"), "")).includes("anthropic/claude-opus-5"),
  );
});

test("a search reaches older versions, finds a model by its catalog name or provider, ranks a name typed whole first, and keeps each harness's models together", () => {
  // Opus 5, the name typed whole, leads Opus 5.5, which begins with it; Cursor's Opus 5.5 ranks as Anthropic's does but stays under its own harness, after Anthropic's.
  assert.deepEqual(ids(matchingModels(rows(undefined), "opus 5")), [
    "anthropic/claude-opus-5",
    "anthropic/claude-opus-5.5",
    "cursor/claude-opus-5.5",
  ]);
  // "claude" is in no label ("Opus 5.5"), only in the catalog names, which find them.
  assert.deepEqual(ids(matchingModels(rows(undefined), "claude")), [
    "anthropic/claude-opus-5.5",
    "anthropic/claude-opus-5",
    "anthropic/claude-sonnet-5",
    "cursor/claude-opus-5.5",
  ]);
  // A provider's word finds its models.
  assert.deepEqual(ids(matchingModels(rows(undefined), "openai")), ["openai/gpt-6.1-sol"]);
  assert.deepEqual(matchingModels(rows(undefined), "nothing like it"), []);
});
