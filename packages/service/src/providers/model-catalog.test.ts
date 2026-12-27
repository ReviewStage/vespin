import {
  agentFallbackChoice,
  defaultChoiceIn,
  MODEL_PROVIDER,
  PERSISTENT_EFFORT,
  standardModelIdOf,
} from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { currentChoiceOf, tokensCostUsd } from "./model-catalog.js";
import { RETIRED_MODEL_PRICES, SUPPORTED_MODELS } from "./supported-models.js";

describe("a choice stored on a model off the supported list", () => {
  it.each([
    {
      stored: { model: "anthropic/claude-opus-4.8-fast", effort: "none" },
      current: { model: "anthropic/claude-opus-5.6", effort: "medium" },
    },
    {
      stored: { model: "anthropic/claude-sonnet-5.5", effort: "low" },
      current: { model: "anthropic/claude-sonnet-5.6", effort: "low" },
    },
    {
      stored: { model: "openai/gpt-5.3-codex", effort: "medium" },
      current: { model: "openai/gpt-6.2-sol", effort: "medium" },
    },
    {
      stored: { model: "anthropic/claude-opus-9", effort: "high" },
      current: { model: "anthropic/claude-opus-9", effort: "high" },
    },
  ] as const)("$stored.model moves to $current.model", ({ stored, current }) => {
    expect(currentChoiceOf(SUPPORTED_MODELS, stored)).toEqual(current);
  });
});

describe("a stored default the member's list does not offer", () => {
  it("moves to its family's current model in that list, the speed dropped where it is not offered", () => {
    expect(
      defaultChoiceIn(SUPPORTED_MODELS, {
        model: "anthropic/claude-opus-4.8-fast",
        effort: "none",
      }),
    ).toEqual({ model: "anthropic/claude-opus-5.6", effort: "medium" });
  });

  it("moves off Gemini 4 Neon, stored or fallen back to, to a Google model the list holds", () => {
    const offered = SUPPORTED_MODELS.filter((model) => model.id !== "google/gemini-4-neon").map(
      (model) =>
        model.provider === MODEL_PROVIDER.GOOGLE ? model : { ...model, credentialMissing: true },
    );

    expect(defaultChoiceIn(offered, { model: "google/gemini-4-neon", effort: "low" })).toEqual({
      model: "google/gemini-4-hydrogen",
      effort: "low",
    });
    expect(agentFallbackChoice(offered).model).toBe("google/gemini-4-hydrogen");
  });
});

it("the persistent effort is listed on GPT-6.3 Astra and Astra Fast alone", () => {
  const persistent = SUPPORTED_MODELS.filter((model) =>
    model.efforts.includes(PERSISTENT_EFFORT.EFFORT),
  );

  expect(persistent.map((model) => model.id)).toEqual([
    "openai/gpt-6.3-astra",
    "openai/gpt-6.3-astra-fast",
  ]);
});

it("no offered model has a Fast or Ultrafast variant left among the retired ones", () => {
  const offered = new Set(SUPPORTED_MODELS.map((model) => model.id));

  const leftBehind = RETIRED_MODEL_PRICES.filter((retired) => {
    const standard = standardModelIdOf(retired.id);

    return standard !== retired.id && offered.has(standard);
  });

  expect(leftBehind.map((model) => model.id)).toEqual([]);
});

describe("supported model pricing", () => {
  it("lists API pricing for every offered model", () => {
    for (const model of SUPPORTED_MODELS) {
      expect(model.pricing, model.id).toBeDefined();
    }
  });

  it("prices Gemini 4 models at their public API list rates", () => {
    const neon = SUPPORTED_MODELS.find((model) => model.id === "google/gemini-4-neon");
    const hydrogen = SUPPORTED_MODELS.find((model) => model.id === "google/gemini-4-hydrogen");
    const carbon = SUPPORTED_MODELS.find((model) => model.id === "google/gemini-4-carbon");

    expect(neon?.pricing).toBeDefined();
    expect(hydrogen?.pricing).toBeDefined();
    expect(carbon?.pricing).toBeDefined();

    if (
      neon?.pricing === undefined ||
      hydrogen?.pricing === undefined ||
      carbon?.pricing === undefined
    ) {
      return;
    }

    expect(
      tokensCostUsd(neon.pricing, {
        inputTokens: 1_000_000,
        cachedInputTokens: 500_000,
        outputTokens: 100_000,
      }),
    ).toBeCloseTo(3.075, 6);

    expect(
      tokensCostUsd(hydrogen.pricing, {
        inputTokens: 1_000_000,
        cachedInputTokens: 0,
        outputTokens: 1_000_000,
      }),
    ).toBeCloseTo(9, 6);

    expect(
      tokensCostUsd(carbon.pricing, {
        inputTokens: 1_000_000,
        cachedInputTokens: 0,
        outputTokens: 1_000_000,
      }),
    ).toBeCloseTo(24, 6);
  });
});
