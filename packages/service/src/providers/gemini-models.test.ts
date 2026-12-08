import { it } from "@effect/vitest";
import { describe, expect } from "vitest";
import { geminiChoiceTaken, geminiLaunchEffort } from "./gemini-models.js";
import { SUPPORTED_MODELS } from "./supported-models.js";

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
    const offered = SUPPORTED_MODELS.find((model) => model.id === id);
    expect(offered?.efforts).toEqual(efforts);
    expect(offered?.contextWindow).toBe(window);

    const modelId = id.replace("google/", "");
    expect(geminiLaunchEffort(modelId, "not-a-level")).toBe(fallback);
    expect(geminiLaunchEffort(modelId, "xhigh")).toBe(efforts.at(-1));
    expect(geminiChoiceTaken({ model: id, effort: "xhigh" }).effort).toBe(efforts.at(-1));
    expect(geminiChoiceTaken({ model: id, effort: "max" }).effort).toBe("max");
  });
});
