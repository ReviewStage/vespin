const SYSTEM_FACE = { ASCENT: 1950 / 2048, DESCENT: 494 / 2048 } as const;

const FALLBACK_DESCENT = 2.8;

export interface InlineChip {
  readonly lineSize: number;
  readonly labelSize: number;
  readonly markSide: number;
  readonly edge: number;
  readonly fontScale: number;
  readonly pixelRatio: number;
}

export function inlineChipDrop(chip: InlineChip): number {
  const { lineSize, labelSize, markSide, edge, fontScale, pixelRatio } = chip;
  const footBelowBaseline = SYSTEM_FACE.DESCENT * lineSize * fontScale - FALLBACK_DESCENT;
  const labelLine = labelSize * (SYSTEM_FACE.ASCENT + SYSTEM_FACE.DESCENT) * fontScale;
  const labelHeight = Math.ceil(labelLine * pixelRatio) / pixelRatio;
  const inside = Math.max(labelHeight, markSide);

  const labelBaselineOverFoot =
    edge + (inside - labelHeight) / 2 + labelHeight - SYSTEM_FACE.ASCENT * labelSize * fontScale;

  return labelBaselineOverFoot - footBelowBaseline;
}
