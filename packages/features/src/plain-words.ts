// plain-words.ts -- markdown as the plain words of a line too short to draw it: a card's title, and a preview's whole words on one line.

import { INLINE_SPAN, readInline } from "./composer-markdown.js";
import { linkLabels } from "./mention-link.js";
import { namedPlainLinks, type PlainLinkNames } from "./place-chip-model.js";

/** The marks a markdown line opens on: a heading's, a quote's, or a list item's, which a description's or a task's first line may carry. */
const LINE_MARKS = /^(?:#{1,6}|>|[-*+]|\d+[.)])\s+/u;

/**
 * The marks of strong emphasis and code left standing in plain words, a run
 * that wraps nothing, which a title drawn as plain words leaves out. Note
 * that `__` stays, because it is more often a name's own (`__init__`) than
 * emphasis.
 */
const STRAY_MARKS = /\*\*|`/gu;

/** A markdown fence's opening or closing line, which plain words leave out. */
const FENCE_LINE = /^\s*(?:```|~~~)/u;

/** What marks words cut short. */
const CUT_MARK = "…";

/**
 * How a description, a worker's task, or a thought is named on its card, its line,
 * and its tab: its first line of words, as plain words, since the line is
 * drawn as text and the markdown is the opened card's. A fence's line is
 * passed over, since its language tag is no words of the text's. Where
 * `links` is handed, each place of ours it spells bare is said by its
 * chip's name, as a row's preview says one.
 */
export function cardTitle(text: string, links?: PlainLinkNames): string {
  const first = text.split("\n").find((line) => line.trim().length > 0 && !FENCE_LINE.test(line));

  if (first === undefined) return "";
  const said = plainLine(first);

  // A place of ours spelled bare is said by its chip's name where the reader hands the names it holds (`namedPlainLinks`), and as written where it hands none, as a copy keeps it.
  return links === undefined ? said : namedPlainLinks(said, links);
}

/**
 * The link left open at the end of `words`, as a cut leaves one: where it
 * starts, its picture's `!` or its `[`, and its label so far without a
 * mention's `@`; none where the words end on no open link. Note that it is
 * read from the last `[` alone, once, so a run of brackets costs one pass.
 */
function openLink(words: string): { readonly at: number; readonly label: string } | undefined {
  const open = words.lastIndexOf("[");

  if (open < 0) return undefined;
  const tail = words.slice(open + 1);
  const close = tail.indexOf("]");

  // An open link's label runs to the end, or closes on `](` with no `)` after it; a line break ends any link.
  if (tail.includes("\n")) return undefined;

  if (close >= 0 && (tail[close + 1] !== "(" || tail.includes(")", close))) return undefined;
  const label = (close < 0 ? tail : tail.slice(0, close)).replace(/^@/u, "");

  return { at: open > 0 && words[open - 1] === "!" ? open - 1 : open, label };
}

/** A line whose cut left a link open, as a thread's title cut before cuts fell on a link's edge (`cutLine`), with that link said by its label so far; any other line as it is. */
function cutLinkNamed(line: string): string {
  if (!line.endsWith(CUT_MARK)) return line;
  const cut = line.slice(0, -CUT_MARK.length);
  const link = openLink(cut);

  return link === undefined ? line : `${cut.slice(0, link.at)}${link.label}${CUT_MARK}`;
}

function plainLine(line: string): string {
  // A link is said by its name, as its chip names it, never its destination, and a picture by its alt words (`linkLabels`); one a cut left open, by its label so far.
  const words = linkLabels(cutLinkNamed(line.trim().replace(LINE_MARKS, "")));

  // Note that the marks are read as a message box reads them (`composer-markdown.ts`), so a preview says what the box showed: each mark's words without its delimiters or the escapes in them, a code span's words as they are, and words wearing none as typed but for a stray mark.
  return readInline(words, [])
    .map((span) => {
      const said = words.slice(span.from, span.to);
      const marked = span.kind === INLINE_SPAN.WORDS && span.marks.length > 0;

      return marked ? said : said.replace(STRAY_MARKS, "");
    })
    .join("")
    .trim();
}

/**
 * The whole of a message's markdown as plain words on one line, as a
 * preview too short to draw markdown reads it: each line as a title reads
 * its first, fences left out, joined by spaces.
 */
export function plainWords(text: string): string {
  return text
    .split("\n")
    .filter((line) => !FENCE_LINE.test(line))
    .map(plainLine)
    .filter((line) => line.length > 0)
    .join(" ");
}

/**
 * Markdown words cut to at most `max` characters, the cut marked "…", on a
 * link's edge: where the cut falls inside a link, the link is left out
 * whole, so no reader is left its half to say as raw Markdown.
 */
export function cutLine(words: string, max: number): string {
  if (words.length <= max) return words;

  const cut = words.slice(0, max - CUT_MARK.length);
  const link = openLink(cut);

  return `${(link === undefined ? cut : cut.slice(0, link.at)).trimEnd()}${CUT_MARK}`;
}
