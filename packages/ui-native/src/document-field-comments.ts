import { type DescriptionBlock, descriptionBlocks } from "@repo/features/description-blocks";
import type { DocumentBlock } from "@repo/features/document-blocks";
import type { NativeCommentMark } from "./document-field-native.js";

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
}

export interface BlockSpan {
  readonly from: number;
  readonly to: number;
  readonly block: number | undefined;
}

export interface WrittenSpans {
  readonly markdown: string;
  readonly spans: readonly BlockSpan[];
}

const KEPT_WRITES = 8;

function piecesSpans(
  pieces: readonly string[],
  blocks: readonly (number | undefined)[],
): readonly BlockSpan[] {
  let at = 0;

  return pieces.map((piece, index) => {
    const from = at;
    at += piece.length;

    return { from, to: at, block: blocks[index] };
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

export function anchoredSpans(
  markdown: string,
  opened: WrittenSpans,
  written: readonly WrittenSpans[],
): readonly BlockSpan[] | undefined {
  if (markdown === opened.markdown) return opened.spans;

  return written.find((each) => each.markdown === markdown)?.spans;
}
