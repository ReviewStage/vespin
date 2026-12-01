import assert from "node:assert/strict";
import { test } from "vitest";
import {
  choiceModelId,
  matchingModels,
  modelSearchRows,
  offeredModels,
  pickedModelId,
  readModelChoice,
  speedOffer,
  speedRead,
  unsearchedModels,
} from "./model-search.js";
import { MODEL_PROVIDER, MODEL_SPEED, type ModelProvider } from "./models-wire.js";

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
  model("google/gemini-4-neon", "Gemini 4 Neon", MODEL_PROVIDER.GOOGLE),
  model("google/gemini-4-hydrogen", "Gemini 4 Hydrogen", MODEL_PROVIDER.GOOGLE),
  model("google/gemini-4-carbon", "Gemini 4 Carbon", MODEL_PROVIDER.GOOGLE),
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
    "google/gemini-4-carbon",
    "google/gemini-4-hydrogen",
    "google/gemini-4-neon",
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

test("a fast or Ultrafast version is folded into its base model by its id, read back as the base at that speed, and offered and kept as every picker offers it", () => {
  const anthropic = (id: string, name: string) => model(id, name, MODEL_PROVIDER.ANTHROPIC);
  const openai = (id: string, name: string) => model(id, name, MODEL_PROVIDER.OPENAI);

  const models = [
    anthropic("anthropic/claude-opus-5.5-fast", "Claude Opus 5.5 (Fast)"),
    anthropic("anthropic/claude-opus-5.5", "Claude Opus 5.5"),
    anthropic("anthropic/claude-fable-5", "Claude Fable 5"),
    // A suffixed id with no base beside it is a model of its own.
    anthropic("anthropic/claude-haiku-4-fast", "Claude Haiku 4 (Fast)"),
    openai("openai/gpt-6.1-sol", "GPT-6.1 Sol"),
    openai("openai/gpt-6.1-sol-ultrafast", "GPT-6.1 Sol (Ultrafast)"),
    openai("openai/gpt-6.1-sol-fast", "GPT-6.1 Sol (Fast)"),
  ];

  const offered = offeredModels(models);
  assert.deepEqual(
    offered.map((each) => [each.model.id, each.fast?.id, each.ultrafast?.id]),
    [
      ["anthropic/claude-opus-5.5", "anthropic/claude-opus-5.5-fast", undefined],
      ["anthropic/claude-fable-5", undefined, undefined],
      ["anthropic/claude-haiku-4-fast", undefined, undefined],
      ["openai/gpt-6.1-sol", "openai/gpt-6.1-sol-fast", "openai/gpt-6.1-sol-ultrafast"],
    ],
  );
  assert.deepEqual(readModelChoice(models, "anthropic/claude-opus-5.5-fast"), {
    base: "anthropic/claude-opus-5.5",
    speed: MODEL_SPEED.FAST,
  });
  assert.deepEqual(readModelChoice(models, "anthropic/claude-opus-5.5"), {
    base: "anthropic/claude-opus-5.5",
    speed: MODEL_SPEED.STANDARD,
  });
  assert.deepEqual(readModelChoice(models, "anthropic/claude-haiku-4-fast"), {
    base: "anthropic/claude-haiku-4-fast",
    speed: MODEL_SPEED.STANDARD,
  });
  assert.deepEqual(readModelChoice(models, "openai/gpt-6.1-sol-ultrafast"), {
    base: "openai/gpt-6.1-sol",
    speed: MODEL_SPEED.ULTRAFAST,
  });
  const [opus, fable, , sol] = offered;
  assert.ok(opus && fable && sol);
  assert.equal(choiceModelId(opus, MODEL_SPEED.FAST), "anthropic/claude-opus-5.5-fast");
  assert.equal(choiceModelId(opus, MODEL_SPEED.STANDARD), "anthropic/claude-opus-5.5");
  assert.equal(
    choiceModelId(fable, MODEL_SPEED.FAST),
    "anthropic/claude-fable-5",
    "no fast version to name",
  );
  assert.equal(choiceModelId(sol, MODEL_SPEED.ULTRAFAST), "openai/gpt-6.1-sol-ultrafast");
  assert.equal(
    choiceModelId(opus, MODEL_SPEED.ULTRAFAST),
    "anthropic/claude-opus-5.5",
    "no Ultrafast version to name",
  );

  // A model with an Ultrafast version offers all three speeds, read from any of its versions.
  const solSpeeds = speedOffer(models, "openai/gpt-6.1-sol-fast");
  assert.deepEqual(solSpeeds?.speeds, [
    MODEL_SPEED.STANDARD,
    MODEL_SPEED.FAST,
    MODEL_SPEED.ULTRAFAST,
  ]);
  assert.equal(solSpeeds?.speed, MODEL_SPEED.FAST);
  assert.equal(solSpeeds?.idAt(MODEL_SPEED.ULTRAFAST), "openai/gpt-6.1-sol-ultrafast");
  assert.deepEqual(speedOffer(models, "anthropic/claude-opus-5.5")?.speeds, [
    MODEL_SPEED.STANDARD,
    MODEL_SPEED.FAST,
  ]);
  assert.equal(speedOffer(models, "anthropic/claude-fable-5"), undefined, "one speed alone");
  assert.equal(
    speedOffer(models, "anthropic/claude-haiku-4-fast"),
    undefined,
    "a suffixed id with no base runs at its one speed",
  );

  // A pick of another model keeps the speed where that model has a version at it.
  assert.equal(
    pickedModelId(models, "openai/gpt-6.1-sol", "anthropic/claude-opus-5.5-fast"),
    "openai/gpt-6.1-sol-fast",
  );
  assert.equal(
    pickedModelId(models, "anthropic/claude-opus-5.5", "openai/gpt-6.1-sol-ultrafast"),
    "anthropic/claude-opus-5.5",
  );
  assert.equal(
    pickedModelId(models, "openai/gpt-6.1-sol", "anthropic/claude-haiku-4-fast"),
    "openai/gpt-6.1-sol",
    "a suffixed id with no base runs at standard speed",
  );

  // Fast rests, said why, only where the model runs at one speed alone.
  assert.deepEqual(speedRead(models, "anthropic/claude-fable-5"), {
    resting: "No fast version of Fable 5",
  });
  const opusRead = speedRead(models, "anthropic/claude-opus-5.5");
  assert.ok(
    opusRead !== undefined && "speeds" in opusRead,
    "a model with a fast version offers it",
  );
  assert.equal(speedRead([], "anthropic/claude-fable-5"), undefined, "no catalog read yet");
});
