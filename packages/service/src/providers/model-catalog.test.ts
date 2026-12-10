import { defaultChoiceIn } from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { currentChoiceOf } from "./model-catalog.js";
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
