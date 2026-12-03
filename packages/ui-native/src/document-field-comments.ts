// document-field-comments.ts -- where a document field stands the counts of its blocks' comment threads: each thread found in the block its anchor falls in, read in the Markdown the service anchored it against, whether the one the field opened on or one the field wrote since.

import {
  type DescriptionBlock,
  descriptionBlocks,
  drawnSpans,
} from "@repo/features/description-blocks";
import { BLOCK_KIND, type DocumentBlock, LIST_MARKER } from "@repo/features/document-blocks";
import type { NativeCommentMark, NativeDocumentLine } from "./document-field-native.js";

/**
 * The service keeps a thread's anchor as offsets into the description's
 * Markdown and moves it with its words on every save, so the threads a page
 * holds are anchored against the description as last saved. A field names
 * each of its lines by the block of the document as read it came from, never
 * by an offset, so while it is typed in a count stays on its block. Once a
 * save lands, the anchors are offsets into the Markdown that save wrote,
 * which typing above a thread has moved it within; the field keeps where it
 * wrote each block in its last few writes (`writtenSpans`, from the pieces
 * `writtenPieces` writes), so a thread is found in its block in whichever
 * Markdown it was anchored against (`anchoredSpans`). In a Markdown the
 * field neither opened on nor wrote, it finds none, so no count stands
 * rather than one beside the wrong block.
 */

/** Where a thread on a block is started: the block's words in the Markdown, and the words it quotes. */
interface CommentPlace {
  readonly from: number;
  readonly to: number;
  readonly quote: string;
}

/** A document's open comment threads, as the field stands their counts beside its blocks, as the read rows do, and starts one on the caret's block from the block's ⋯. */
export interface DocumentComments {
  /** The Markdown the threads' anchors are offsets into: the description as the service last saved it, which moves each anchor with its words on every save. */
  readonly markdown: string;
  /** The Markdown of the save still out, against which the threads come anchored once it is answered; none while none is out. */
  readonly sending?: string | undefined;
  /** Each open thread on the words, oldest first: where its quoted words start in `markdown`, and what opens it. */
  readonly threads: readonly { readonly at: number; readonly onOpen: () => void }[];
  /** How a block's count of threads is heard. */
  readonly heard: (count: number) => string;
  /** Starts a thread on a block's words. */
  readonly onBlockComment: (place: CommentPlace) => void;
  /** The words each open thread on words selected stands on, by offsets into `markdown`, which the field underlines at rest as the read rows did; none marks nothing. */
  readonly marked?:
    | readonly { readonly from: number; readonly to: number; readonly id: string }[]
    | undefined;
  /** Opens the thread marked words stand under, by its id. */
  readonly onOpenMarked?: ((id: string) => void) | undefined;
}

/** Where a block stands in a Markdown the field read or wrote: its piece, and the block of the document as read it came from, which the field's lines name it by; none for a block made in the field. */
export interface BlockSpan {
  readonly from: number;
  readonly to: number;
  readonly block: number | undefined;
  /** Where the block stands among the blocks the Markdown was read or written as, which the field's lines name it by (`FieldLine.block`), a block made in the field among them. */
  readonly key: number;
}

/** A Markdown the field wrote, and where each block stands in it. */
export interface WrittenSpans {
  readonly markdown: string;
  readonly spans: readonly BlockSpan[];
}

/** How many of its own writes the field keeps the blocks' places of, so threads the service anchored against a save a few keys back still find their blocks. */
const KEPT_WRITES = 8;

/** The character the view draws a pill, a card, a picture, a table, a task's box and a rule as. */
const OBJECT_CHARACTER = "\uFFFC";

/** Where each of `pieces` stands, end to end, each naming its block. */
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

/** Where each block of the document as read stands in the Markdown it was read from, its sources joined being the Markdown exactly (`documentBlocks`). */
export function readSpans(blocks: readonly DocumentBlock[]): readonly BlockSpan[] {
  return piecesSpans(
    blocks.map((block) => block.source),
    blocks.map((_, index) => index),
  );
}

/** The counts a field stands beside its blocks, and the opener of each block's oldest thread, by the block. */
export interface BlockThreads {
  readonly marks: readonly NativeCommentMark[];
  readonly opens: ReadonlyMap<number, () => void>;
}

/** Each block's count of the threads on its words, and the oldest's opener, by the block. */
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

/** Where each block stands in a Markdown the field wrote from its pieces (`writtenPieces`), each piece naming the block of the document as read it came from, as the edited blocks it wrote name it. */
export function writtenSpans(
  pieces: readonly string[],
  blocks: readonly (number | undefined)[],
): WrittenSpans {
  return { markdown: pieces.join(""), spans: piecesSpans(pieces, blocks) };
}

/**
 * The field's writes kept with `write` the newest, the oldest past
 * `KEPT_WRITES` let go, but for those `anchoring` names: the Markdown the
 * threads are anchored against now, and the one a save still out sends,
 * against which they come anchored once it is answered. Typing goes on
 * between saves and while one is out, so those writes are kept however
 * many keys come after them.
 */
export function keptWrites(
  write: WrittenSpans,
  before: readonly WrittenSpans[],
  anchoring: readonly (string | undefined)[],
): readonly WrittenSpans[] {
  const recent = [write, ...before].slice(0, KEPT_WRITES);

  const held = before.filter((each) => anchoring.includes(each.markdown) && !recent.includes(each));

  return held.length === 0 ? recent : [...recent, ...held];
}

/**
 * Where a thread started from a field's block is placed: the block of
 * `markdown` as the comment sheet reads it (`descriptionBlocks`) that the
 * field's block starts in, its span and its whole words, as a read row's
 * Comment starts one; none where it holds no words. Note that the field's
 * span runs on over the blank line after its block, which the sheet's does
 * not, and the sheet finds a thread's block by its exact span and words.
 */
export function commentPlace(markdown: string, span: BlockSpan): CommentPlace | undefined {
  return placeIn(descriptionBlocks(markdown), span);
}

/** The comment sheet's block a field's block starts in, among `blocks`, with its words; none where it holds no words. */
function placeIn(blocks: readonly DescriptionBlock[], span: BlockSpan): CommentPlace | undefined {
  const block = blocks.find((each) => each.to > span.from && each.from < span.to);

  return block?.quote === undefined
    ? undefined
    : { from: block.from, to: block.to, quote: block.quote };
}

/** The field's blocks a thread can be started on, the comment sheet's block they start in holding words to quote, read in `markdown` once; a rule, which holds none, is not among them. */
export function commentableBlocks(
  markdown: string,
  spans: readonly BlockSpan[],
): readonly number[] {
  const blocks = descriptionBlocks(markdown);

  return spans.flatMap((span) =>
    span.block !== undefined && placeIn(blocks, span) !== undefined ? [span.block] : [],
  );
}

/**
 * Where each block the field draws now stands in `markdown`, the Markdown
 * the threads were anchored against, paired with the lines it draws by their
 * keys: the field's own newest write while it draws its own edited lines
 * (`written`, newest first), else the Markdown it opened on; none where that
 * is not `markdown`. Note that an edit can write the Markdown it opened on
 * again, as a blank paragraph typed at the start writes the newlines already
 * there, while its lines are keyed by the edit, so the opening's places
 * would pair each block with the line before it.
 */
export function drawnBlockSpans(
  markdown: string,
  opened: WrittenSpans,
  written: readonly WrittenSpans[] | undefined,
): readonly BlockSpan[] | undefined {
  const shown = written === undefined ? opened : written[0];

  return shown?.markdown === markdown ? shown.spans : undefined;
}

/** Where each block stands in `markdown`, the Markdown the threads were anchored against: the one the field opened on, or one of its writes; none where it is neither. */
export function anchoredSpans(
  markdown: string,
  opened: WrittenSpans,
  written: readonly WrittenSpans[],
): readonly BlockSpan[] | undefined {
  if (markdown === opened.markdown) return opened.spans;

  return written.find((each) => each.markdown === markdown)?.spans;
}

/** What a line draws as: a nested item as its own list's item, any other line as its block, as the view reads it (`LineFacts.itemKind`). */
function drawnKind(line: NativeDocumentLine): string {
  const listed =
    line.kind === BLOCK_KIND.BULLET_LIST ||
    line.kind === BLOCK_KIND.ORDERED_LIST ||
    line.kind === BLOCK_KIND.TASK_LIST;

  if (!listed || (line.depth ?? 0) <= 0) return line.kind;

  if (line.marker === LIST_MARKER.ORDERED) return BLOCK_KIND.ORDERED_LIST;

  return line.marker === LIST_MARKER.TASK ? BLOCK_KIND.TASK_LIST : BLOCK_KIND.BULLET_LIST;
}

/** A line's words as the view draws them (`DocumentFieldView.drawn`): a task's box and the space after it before its words, a rule, and each pill, card, picture and table the object character. */
function drawnLine(line: NativeDocumentLine): string {
  const kind = drawnKind(line);
  const box = kind === BLOCK_KIND.TASK_LIST ? `${OBJECT_CHARACTER} ` : "";
  const rule = kind === BLOCK_KIND.RULE ? OBJECT_CHARACTER : "";

  return (
    box + rule + line.runs.map((run) => ("text" in run ? run.text : OBJECT_CHARACTER)).join("")
  );
}

/** The words the view draws, and where each of the field's blocks is drawn in them, by the key its lines name it by. */
export interface DrawnDocument {
  readonly text: string;
  readonly blocks: ReadonlyMap<number, { readonly from: number; readonly to: number }>;
}

/** The words the view draws `lines` as, a line each, and where each of the field's blocks is drawn in them, a block made in the field among them. */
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

/**
 * Where the words threads stand on, `marked` in `markdown`, stand in the
 * words the view draws, each read within its own block alone: the block's
 * Markdown (`blocks`, where each stands in `markdown`) against the lines the
 * view draws it as, so a block the view draws as one character, a table's,
 * never lends its words to a block that repeats them. A span over several
 * blocks is drawn in each; one a block draws none of stands nowhere there.
 */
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
