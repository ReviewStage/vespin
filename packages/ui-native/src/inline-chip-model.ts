import { MARKDOWN_RUN, type MarkdownRun } from "./markdown-model.js";
import { LINE_HEIGHT_SCALE } from "./tokens/type.js";

const TEXT_FACE = { ASCENT: 1.005, DESCENT: 0.295 } as const;

const FALLBACK_DESCENT = 2.8;

const WIDEST = { SHARE: 0.78, LEAST: 120 } as const;

const NO_BREAK = "\u2060";

const OPENS_ONTO_CHIP = /[([{"'“‘]$/u;

const CLOSES_AFTER_CHIP = /^[,)\]}.:;!?"'”’]/u;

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

export function inlineChipMaxWidth(lineWidth: number): number {
  return Math.min(lineWidth, Math.max(lineWidth * WIDEST.SHARE, WIDEST.LEAST));
}

function drawsChip(run: MarkdownRun | undefined): boolean {
  return run?.kind === MARKDOWN_RUN.CHIP || run?.kind === MARKDOWN_RUN.PICTURE;
}

function endsLine(run: MarkdownRun): boolean {
  return (
    run.kind === MARKDOWN_RUN.BREAK || (run.kind === MARKDOWN_RUN.WORDS && run.text.endsWith("\n"))
  );
}

export function wordsLeadingChip(before: MarkdownRun | undefined): string {
  return before === undefined || endsLine(before) ? NO_BREAK : "";
}

export function wordsBesideChips(
  text: string,
  before: MarkdownRun | undefined,
  after: MarkdownRun | undefined,
): string {
  const lead = drawsChip(before) && CLOSES_AFTER_CHIP.test(text) ? NO_BREAK : "";
  const tail = drawsChip(after) && OPENS_ONTO_CHIP.test(text) ? NO_BREAK : "";

  return `${lead}${text}${tail}`;
}
