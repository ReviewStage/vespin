import { expect, it } from "vitest";
import { MODEL_FALLBACK_REASON } from "./agent-wire.js";
import { modelFallbackNote, modelFallbackWords } from "./model-fallback.js";

it("names the model left out and the one running", () => {
  expect(
    modelFallbackWords(MODEL_FALLBACK_REASON.MODEL_NOT_IN_PLAN, {
      chosen: "Gemini 4 Neon",
      active: "Gemini 4 Hydrogen",
    }),
  ).toBe("Gemini 4 Neon isn't in the plan. Running on Gemini 4 Hydrogen.");
});

it("leaves the chosen model's name out of the note under its own row", () => {
  expect(modelFallbackNote(MODEL_FALLBACK_REASON.MODEL_NOT_IN_PLAN, "Gemini 4 Hydrogen")).toBe(
    "Not in your plan. Running on Gemini 4 Hydrogen for now.",
  );
});
