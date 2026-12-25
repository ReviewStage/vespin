import { LINE_HEIGHT_SCALE } from "./tokens/type.js";

const TEXT_FACE = { ASCENT: 1.005, DESCENT: 0.295 } as const;

const FALLBACK_DESCENT = 2.8;

export interface InlineChip {
  readonly lineSize: number;
  readonly lineHeight: number;
  readonly labelSize: number;
  readonly markSide: number;
  readonly edge: number;
  readonly fontScale: number;
  readonly pixelRatio: number;
}

export function inlineChipDrop(chip: InlineChip): number {
  const { lineSize, lineHeight, labelSize, markSide, edge, fontScale, pixelRatio } = chip;
  const faceHeight = lineSize * (TEXT_FACE.ASCENT + TEXT_FACE.DESCENT);
  const leadingBelow = Math.max(lineHeight - faceHeight, 0) / 2;

  const footBelowBaseline =
    (TEXT_FACE.DESCENT * lineSize + leadingBelow) * fontScale - FALLBACK_DESCENT;

  const labelLine = labelSize * LINE_HEIGHT_SCALE * fontScale;
  const labelHeight = Math.ceil(labelLine * pixelRatio) / pixelRatio;
  const inside = Math.max(labelHeight, markSide);

  const labelBaselineOverFoot =
    edge +
    (inside - labelHeight) / 2 +
    labelHeight -
    labelLine +
    TEXT_FACE.DESCENT * labelSize * fontScale;

  return labelBaselineOverFoot - footBelowBaseline;
}
