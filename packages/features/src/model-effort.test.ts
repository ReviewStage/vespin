import { describe, expect, it } from "vitest";
import {
  choiceAtModel,
  effortsOf,
  offeredInWorkspace,
  persistentStatusWords,
} from "./model-effort.js";
import { type CatalogModel, MODEL_PROVIDER, PERSISTENT_EFFORT } from "./models-wire.js";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

const MODELS: readonly CatalogModel[] = [
  {
    id: "openai/gpt-6.3-astra",
    name: "GPT-6.3 Astra",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: [...EFFORTS, PERSISTENT_EFFORT.EFFORT],
    defaultEffort: "low",
  },
  {
    id: "openai/gpt-6-luna",
    name: "GPT-6 Luna",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: EFFORTS,
    defaultEffort: "medium",
  },
  {
    id: "anthropic/claude-opus-5.5",
    name: "Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: EFFORTS,
  },
];

describe("choiceAtModel", () => {
  it("moves a persistent choice to a model without persistent at that model's own default effort, as Codex does", () => {
    expect(
      choiceAtModel(MODELS, "openai/gpt-6-luna", { effort: PERSISTENT_EFFORT.EFFORT }),
    ).toEqual({ model: "openai/gpt-6-luna", effort: "medium" });
  });

  it("keeps persistent on a model that offers it, and moves a ranked effort as before", () => {
    expect(
      choiceAtModel(MODELS, "openai/gpt-6.3-astra", { effort: PERSISTENT_EFFORT.EFFORT }),
    ).toEqual({ model: "openai/gpt-6.3-astra", effort: PERSISTENT_EFFORT.EFFORT });
    expect(choiceAtModel(MODELS, "openai/gpt-6-luna", { effort: "xhigh" })).toEqual({
      model: "openai/gpt-6-luna",
      effort: "xhigh",
    });
  });
});

describe("offeredInWorkspace", () => {
  it("offers persistent only where the workspace turned persistent reasoning on", () => {
    const astra = MODELS[0]?.id ?? "";

    expect(effortsOf(offeredInWorkspace(MODELS, { persistentReasoning: true }), astra)).toContain(
      PERSISTENT_EFFORT.EFFORT,
    );

    for (const workspace of [{ persistentReasoning: false }, {}, undefined]) {
      expect(effortsOf(offeredInWorkspace(MODELS, workspace), astra)).toEqual(EFFORTS);
    }
  });
});

describe("persistentStatusWords", () => {
  const START = 1_000_000;

  it("reads as Codex 0.178.0's footer while a persistent turn runs, sleeps, or stands idle", () => {
    expect(persistentStatusWords(false, START, START + 135_000)).toBe("∞ Persistent (2m 15s)");
    expect(persistentStatusWords(false, START, START + 9_000)).toBe("∞ Persistent (9s)");
    expect(persistentStatusWords(false, START, START + 3_661_000)).toBe(
      "∞ Persistent (1h 01m 01s)",
    );
    expect(persistentStatusWords(true, START, START + 135_000)).toBe("∞ Sleeping");
    expect(persistentStatusWords(false)).toBe("∞ Persistent");
  });
});
