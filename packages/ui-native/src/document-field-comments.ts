import {
  type DescriptionBlock,
  descriptionBlocks,
  drawnSpans,
} from "@repo/features/description-blocks";
import { BLOCK_KIND, type DocumentBlock, LIST_MARKER } from "@repo/features/document-blocks";
import type { NativeCommentMark, NativeDocumentLine } from "./document-field-native.js";

interface CommentPlace {
  readonly from: number;
  readonly to: number;
  readonly quote: string;
}

export interface DocumentComments {
  readonly markdown: string;
  readonly sending?: string | undefined;
  readonly threads: readonly { readonly at: number; readonly onOpen: () => void }[];
  readonly heard: (count: number) => string;
  readonly onBlockComment: (place: CommentPlace) => void;
  readonly marked?:
    | readonly { readonly from: number; readonly to: number; readonly id: string }[]
    | undefined;
  readonly onOpenMarked?: ((id: string) => void) | undefined;
}

export interface BlockSpan {
  readonly from: number;
  readonly to: number;
  readonly block: number | undefined;
  readonly key: number;
}

export interface WrittenSpans {
  readonly markdown: string;
  readonly spans: readonly BlockSpan[];
}

const KEPT_WRITES = 8;

const OBJECT_CHARACTER = "\uFFFC";

function piecesSpans(
  pieces: readonly string[],
  blocks: readonly (number | undefined)[],
): readonly BlockSpan[] {
  let at = 0;

  return pieces.map((piece, index) => {
    const from = at;
    at += piece.length;

    return { from, to: at, block: blocks[index], key: index };
  });
}

export function readSpans(blocks: readonly DocumentBlock[]): readonly BlockSpan[] {
  return piecesSpans(
    blocks.map((block) => block.source),
    blocks.map((_, index) => index),
  );
}

export interface BlockThreads {
  readonly marks: readonly NativeCommentMark[];
  readonly opens: ReadonlyMap<number, () => void>;
}

export function blockThreads(
  spans: readonly BlockSpan[],
  comments: DocumentComments,
): BlockThreads {
  const counts = new Map<number, number>();
  const opens = new Map<number, () => void>();

  for (const thread of comments.threads) {
    const block = spans.find((span) => thread.at >= span.from && thread.at < span.to)?.block;

    if (block === undefined) continue;
    counts.set(block, (counts.get(block) ?? 0) + 1);

    if (!opens.has(block)) opens.set(block, thread.onOpen);
  }

  const marks = [...counts].map(([block, count]) => ({
    block,
    count,
    heard: comments.heard(count),
  }));

  return { marks, opens };
}

export function writtenSpans(
  pieces: readonly string[],
  blocks: readonly (number | undefined)[],
): WrittenSpans {
  return { markdown: pieces.join(""), spans: piecesSpans(pieces, blocks) };
}

export function keptWrites(
  write: WrittenSpans,
  before: readonly WrittenSpans[],
  anchoring: readonly (string | undefined)[],
): readonly WrittenSpans[] {
  const recent = [write, ...before].slice(0, KEPT_WRITES);

  const held = before.filter((each) => anchoring.includes(each.markdown) && !recent.includes(each));

  return held.length === 0 ? recent : [...recent, ...held];
}

export function commentPlace(markdown: string, span: BlockSpan): CommentPlace | undefined {
  return placeIn(descriptionBlocks(markdown), span);
}

function placeIn(blocks: readonly DescriptionBlock[], span: BlockSpan): CommentPlace | undefined {
  const block = blocks.find((each) => each.to > span.from && each.from < span.to);

  return block?.quote === undefined
    ? undefined
    : { from: block.from, to: block.to, quote: block.quote };
}

export function commentableBlocks(
  markdown: string,
  spans: readonly BlockSpan[],
): readonly number[] {
  const blocks = descriptionBlocks(markdown);

  return spans.flatMap((span) =>
    span.block !== undefined && placeIn(blocks, span) !== undefined ? [span.block] : [],
  );
}

export function drawnBlockSpans(
  markdown: string,
  opened: WrittenSpans,
  written: readonly WrittenSpans[] | undefined,
): readonly BlockSpan[] | undefined {
  const shown = written === undefined ? opened : written[0];

  return shown?.markdown === markdown ? shown.spans : undefined;
}

export function anchoredSpans(
  markdown: string,
  opened: WrittenSpans,
  written: readonly WrittenSpans[],
): readonly BlockSpan[] | undefined {
  if (markdown === opened.markdown) return opened.spans;

  return written.find((each) => each.markdown === markdown)?.spans;
}

function drawnKind(line: NativeDocumentLine): string {
  const listed =
    line.kind === BLOCK_KIND.BULLET_LIST ||
    line.kind === BLOCK_KIND.ORDERED_LIST ||
    line.kind === BLOCK_KIND.TASK_LIST;

  if (!listed || (line.depth ?? 0) <= 0) return line.kind;

  if (line.marker === LIST_MARKER.ORDERED) return BLOCK_KIND.ORDERED_LIST;

  return line.marker === LIST_MARKER.TASK ? BLOCK_KIND.TASK_LIST : BLOCK_KIND.BULLET_LIST;
}

function drawnLine(line: NativeDocumentLine): string {
  const kind = drawnKind(line);
  const box = kind === BLOCK_KIND.TASK_LIST ? `${OBJECT_CHARACTER} ` : "";
  const rule = kind === BLOCK_KIND.RULE ? OBJECT_CHARACTER : "";

  return (
    box + rule + line.runs.map((run) => ("text" in run ? run.text : OBJECT_CHARACTER)).join("")
  );
}

export interface DrawnDocument {
  readonly text: string;
  readonly blocks: ReadonlyMap<number, { readonly from: number; readonly to: number }>;
}

export function drawnDocument(lines: readonly NativeDocumentLine[]): DrawnDocument {
  const blocks = new Map<number, { from: number; to: number }>();
  let text = "";

  lines.forEach((line, at) => {
    const from = text.length;
    text += drawnLine(line);
    const held = blocks.get(line.block);
    blocks.set(line.block, { from: held?.from ?? from, to: text.length });

    if (at < lines.length - 1) text += "\n";
  });

  return { text, blocks };
}

export function markedDrawn(
  markdown: string,
  blocks: readonly BlockSpan[],
  drawn: DrawnDocument,
  marked: readonly { readonly from: number; readonly to: number; readonly id: string }[],
): readonly { readonly from: number; readonly to: number; readonly id: string }[] {
  return blocks.flatMap((block) => {
    const at = drawn.blocks.get(block.key);
    const on = marked.filter((span) => span.from < block.to && span.to > block.from);

    if (at === undefined || on.length === 0) return [];

    const local = on.map((span) => ({
      from: Math.max(span.from, block.from) - block.from,
      to: Math.min(span.to, block.to) - block.from,
    }));

    const placed = drawnSpans(
      markdown.slice(block.from, block.to),
      drawn.text.slice(at.from, at.to),
      local,
    );

    return on.flatMap((span, index) => {
      const range = placed[index];

      return range === undefined
        ? []
        : [{ from: at.from + range.from, to: at.from + range.to, id: span.id }];
    });
  });
}
