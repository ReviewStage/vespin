import { defaultChoiceIn, PERSISTENT_EFFORT } from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { currentChoiceOf, offeredForClient, tokensCostUsd } from "./model-catalog.js";
import { SUPPORTED_MODELS } from "./supported-models.js";

describe("a choice stored on a model off the supported list", () => {
  it.each([
    {
      stored: { model: "anthropic/claude-opus-4.8-fast", effort: "none" },
      current: { model: "anthropic/claude-opus-5.6", effort: "medium" },
    },
    {
      stored: { model: "anthropic/claude-opus-5.5", effort: "high" },
      current: { model: "anthropic/claude-opus-5.6", effort: "high" },
    },
    {
      stored: { model: "anthropic/claude-opus-5.5-fast", effort: "medium" },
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
        model: "anthropic/claude-opus-5.5-fast",
        effort: "none",
      }),
    ).toEqual({ model: "anthropic/claude-opus-5.6", effort: "medium" });
  });
});

describe("the persistent effort on the wire", () => {
  const persistentOn = (apiVersion: number | undefined) =>
    offeredForClient(SUPPORTED_MODELS, apiVersion).flatMap((model) =>
      model.efforts.includes(PERSISTENT_EFFORT.EFFORT) ? [model.id] : [],
    );

  it("is listed on GPT-6.3 Astra and Astra Fast only to a client at API 29 or later, never to an older one", () => {
    expect(persistentOn(PERSISTENT_EFFORT.API_VERSION)).toEqual([
      "openai/gpt-6.3-astra",
      "openai/gpt-6.3-astra-fast",
    ]);
    expect(persistentOn(PERSISTENT_EFFORT.API_VERSION - 1)).toEqual([]);
    expect(persistentOn(undefined)).toEqual([]);
  });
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
