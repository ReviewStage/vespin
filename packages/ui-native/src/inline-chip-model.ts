// inline-chip-model.ts -- how far a chip standing in a line of words is dropped from where React Native sets it, so its words sit on the line's baseline.

/**
 * The system face's (SF Pro's) heights, as shares of its size, from its font
 * tables: 1950 units above the baseline and 494 below, in 2048 to the em, so
 * a line of it stands 2444 units tall with no leading.
 */
const SYSTEM_FACE = { ASCENT: 1950 / 2048, DESCENT: 494 / 2048 } as const;

/**
 * How far below the baseline, in points, the 12-point face TextKit falls
 * back to reaches. React Native hands an inline view's run no font, so TextKit
 * sets it in that face, and React Native then lifts the view by that face's
 * descent from the foot of the line (`RCTTextLayoutManager`'s attachment
 * frame). Note that it never scales with the reader's text size, so no drop
 * proportional to the words' size holds at every size. Helvetica's 12 points
 * reach 2.76 and the system face's 2.89; either sits within a third of a
 * pixel of this, and a TestFlight screenshot of Nov 28, 2026 fits it.
 */
const FALLBACK_DESCENT = 2.8;

/** A chip in a line of words, in points before the reader's text scale but where named otherwise. */
export interface InlineChip {
  /** The size of the line's own words, which the line's foot is set by. */
  readonly lineSize: number;
  /** The size of the chip's words. */
  readonly labelSize: number;
  /** The side of the tallest mark beside its words, already at the reader's scale. */
  readonly markSide: number;
  /** The chip's edge, a hairline or none, already in points. */
  readonly edge: number;
  /** The reader's text scale (`useWindowDimensions().fontScale`). */
  readonly fontScale: number;
  /** Device pixels to a point, which React Native rounds a line of words' height up to. */
  readonly pixelRatio: number;
}

/**
 * How far down to move a chip from where React Native sets it in a line of
 * words, in points, so its words' baseline sits on the line's, as the
 * panel's pill sits: React Native stands the chip's foot as far below the
 * line's baseline as the line's words reach less the fallback face's descent
 * (`FALLBACK_DESCENT`), and the chip's words stand their own descent, and any
 * room a taller mark or its edge leaves, above its foot. Its fill then
 * centers on the words' lowercase and capital heights, as the panel's does.
 */
export function inlineChipDrop(chip: InlineChip): number {
  const { lineSize, labelSize, markSide, edge, fontScale, pixelRatio } = chip;
  const footBelowBaseline = SYSTEM_FACE.DESCENT * lineSize * fontScale - FALLBACK_DESCENT;
  const labelLine = labelSize * (SYSTEM_FACE.ASCENT + SYSTEM_FACE.DESCENT) * fontScale;
  // Note that React Native rounds a line of words' height up to the pixel, below its baseline.
  const labelHeight = Math.ceil(labelLine * pixelRatio) / pixelRatio;
  const inside = Math.max(labelHeight, markSide);

  const labelBaselineOverFoot =
    edge + (inside - labelHeight) / 2 + labelHeight - SYSTEM_FACE.ASCENT * labelSize * fontScale;

  return labelBaselineOverFoot - footBelowBaseline;
}
