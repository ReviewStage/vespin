import { describe, expect, it } from "vitest";
import { inlineChipDrop, inlineMarkRise } from "./inline-chip-model.js";

describe("inlineChipDrop", () => {
  const message = { lineSize: 17, labelSize: 15, edge: 0, pixelRatio: 3 };

  it.each([
    { where: "a 25 pt message line", lineHeight: 25, fontScale: 1, drop: 0.87 },
    { where: "a 25 pt message line at twice the size", lineHeight: 25, fontScale: 2, drop: -1.07 },
    { where: "a line with no room over its face", lineHeight: 20.281, fontScale: 1, drop: 2.32 },
  ])("sits a chip's words on the baseline of $where", ({ lineHeight, fontScale, drop }) => {
    const chip = { ...message, lineHeight, fontScale, markSide: 15 * fontScale };

    expect(inlineChipDrop(chip)).toBeCloseTo(drop, 1);
  });
});

describe("inlineMarkRise", () => {
  it.each([
    { fontScale: 1, rise: 0.86 },
    { fontScale: 2, rise: 1.71 },
  ])(
    "centers a mark on its label's capitals at $fontScale times the size",
    ({ fontScale, rise }) => {
      expect(inlineMarkRise({ labelSize: 15, fontScale, pixelRatio: 3 })).toBeCloseTo(rise, 1);
    },
  );
});
