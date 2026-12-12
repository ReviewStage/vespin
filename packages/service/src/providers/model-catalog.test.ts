import { defaultChoiceIn } from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { currentChoiceOf, tokensCostUsd } from "./model-catalog.js";
import { SUPPORTED_MODELS } from "./supported-models.js";

describe("a choice stored on a model off the supported list", () => {
  it.each([
    {
      stored: { model: "anthropic/claude-opus-4.8-fast", effort: "none" },
      current: { model: "anthropic/claude-opus-5.5-fast", effort: "medium" },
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
    const offered = SUPPORTED_MODELS.filter(
      (model) => model.id !== "anthropic/claude-opus-5.5-fast",
    );

    expect(
      defaultChoiceIn(offered, { model: "anthropic/claude-opus-4.8-fast", effort: "none" }),
    ).toEqual({ model: "anthropic/claude-opus-5.5", effort: "medium" });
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
