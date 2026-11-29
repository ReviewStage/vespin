// inline-chip-model.test.ts -- a chip in a line of words is dropped so its words sit on the line's baseline, at every text size.

import { describe, expect, it } from "vitest";
import { inlineChipDrop } from "./inline-chip-model.js";

describe("a chip in a line of words", () => {
  // Each drop is worked by hand from SF Pro's tables (1950 up, 494 down, in 2048) and the 2.8 pt the fallback face reaches below the baseline: the chip's words' baseline over its foot, less how far below the line's baseline React Native stands that foot.
  it.each([
    {
      // 18 (17.90 rounded up to the pixel) − 14.28 = 3.72 over its foot; 4.10 − 2.8 = 1.30 below the baseline.
      where: "a message's line at the default size",
      chip: { lineSize: 17, labelSize: 15, markSide: 15, edge: 0, fontScale: 1, pixelRatio: 3 },
      drop: 2.42,
    },
    {
      // 36 − 28.56 = 7.44 over its foot; 8.20 − 2.8 = 5.40 below the baseline, so the drop shrinks as the words grow.
      where: "a message's line at twice the size",
      chip: { lineSize: 17, labelSize: 15, markSide: 30, edge: 0, fontScale: 2, pixelRatio: 3 },
      drop: 2.03,
    },
    {
      // A hairline edge and 3.72 over its foot; 3.62 − 2.8 = 0.82 below a muted line's baseline.
      where: "a picture's chip in a muted line",
      chip: { lineSize: 15, labelSize: 15, markSide: 17, edge: 1 / 3, fontScale: 1, pixelRatio: 3 },
      drop: 3.23,
    },
  ])("sits on the baseline in $where", ({ chip, drop }) => {
    expect(inlineChipDrop(chip)).toBeCloseTo(drop, 2);
  });
});
