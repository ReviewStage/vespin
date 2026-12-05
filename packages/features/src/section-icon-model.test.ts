import { describe, expect, it } from "vitest";
import { glyphChoices } from "./section-icon-model.js";

describe("glyphChoices", () => {
  it("leads with the suggested glyphs in their own order, then every other glyph by its name", () => {
    const choices = glyphChoices([
      "Zap",
      "ArrowUp1",
      "Activity",
      "Folder",
      "ArrowUp",
      "AArrowDown",
    ]);

    expect(choices.map((choice) => choice.glyph)).toEqual([
      "folder",
      "zap",
      "a-arrow-down",
      "activity",
      "arrow-up",
      "arrow-up1",
    ]);
  });
});
