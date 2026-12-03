import { it } from "@effect/vitest";
import { describe, expect } from "vitest";
import { geminiChoiceTaken, geminiLaunchEffort, withGeminiModels } from "./gemini-models.js";

// Typed from Google's pages: thinking.md and the models' pages for the efforts and defaults,
// and agy's models page (antigravity.google/docs/models.md) for Neon's 512K window.
const DOCUMENTED = [
  {
    id: "google/gemini-4-neon",
    efforts: ["low", "medium", "high", "xhigh"],
    fallback: "high",
    window: 512_000,
  },
  {
    id: "google/gemini-4-hydrogen",
    efforts: ["low", "medium", "high", "xhigh"],
    fallback: "high",
    window: 1_048_576,
  },
  {
    id: "google/gemini-4-carbon",
    efforts: ["low", "medium", "high"],
    fallback: "medium",
    window: 1_048_576,
  },
];

describe("Gemini's models against Google's pages", () => {
  it.each(DOCUMENTED)("$id", ({ id, efforts, fallback, window }) => {
    const offered = withGeminiModels([], true).find((model) => model.id === id);
    expect(offered?.efforts).toEqual(efforts);
    expect(offered?.contextWindow).toBe(window);

    const modelId = id.replace("google/", "");
    expect(geminiLaunchEffort(modelId, "not-a-level")).toBe(fallback);
    // An effort the model does not take, such as Carbon's xhigh, runs at its highest level.
    expect(geminiLaunchEffort(modelId, "xhigh")).toBe(efforts.at(-1));
    // A choice saved at xhigh is lowered the same way before a start validates it.
    expect(geminiChoiceTaken({ model: id, effort: "xhigh" }).effort).toBe(efforts.at(-1));
    // Any other effort stays for the catalog to refuse.
    expect(geminiChoiceTaken({ model: id, effort: "max" }).effort).toBe("max");
  });
});
