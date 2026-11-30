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

/** How many messages' plain words are kept (`plainWords`): more than every preview an Inbox mounts draws, about a screen of rows of six messages each. */
const PLAIN_WORDS_KEPT = 1000;

/** Each message's plain words by its text, the oldest read first, so a message read again is said from what was said before. */
const plainWordsKept = new Map<string, string>();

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

/** Where a forward read of a line stands: outside any link, in a link's label, or in its address after `](`. */
const LINK_READ = {
  OUTSIDE: "outside",
  LABEL: "label",
  ADDRESS: "address",
} as const;

type LinkRead = (typeof LINK_READ)[keyof typeof LINK_READ];

/**
 * The link left open at the end of `words`, as a cut leaves one: where it
 * starts, its picture's `!` or its `[`, and its label so far without a
 * mention's `@`; none where the words end on no open link. Note that the
 * words are read once, front to back, so a run of brackets costs one pass,
 * and that a bracket inside a link's address, as a route's `[slug]`, leaves
 * the link it stands in as the one read; a `[` inside a label starts the
 * link again, as markdown reads nested brackets.
 */
function openLink(words: string): { readonly at: number; readonly label: string } | undefined {
  let read: LinkRead = LINK_READ.OUTSIDE;
  let open = 0;
  let close = 0;

  for (let at = 0; at < words.length; at += 1) {
    const character = words[at];

    if (character === "\n") read = LINK_READ.OUTSIDE;
    else if (read === LINK_READ.ADDRESS) {
      if (character === ")") read = LINK_READ.OUTSIDE;
    } else if (character === "[") {
      read = LINK_READ.LABEL;
      open = at;
    } else if (read === LINK_READ.LABEL && character === "]") {
      read = words[at + 1] === "(" ? LINK_READ.ADDRESS : LINK_READ.OUTSIDE;
      close = at;
      at += read === LINK_READ.ADDRESS ? 1 : 0;
    }
  }

  if (read === LINK_READ.OUTSIDE) return undefined;
  const label = words.slice(open + 1, read === LINK_READ.LABEL ? words.length : close);

  return {
    at: open > 0 && words[open - 1] === "!" ? open - 1 : open,
    label: label.replace(/^@/u, ""),
  };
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
  const kept = plainWordsKept.get(text);

  if (kept !== undefined) return kept;

  const said = text
    .split("\n")
    .filter((line) => !FENCE_LINE.test(line))
    .map(plainLine)
    .filter((line) => line.length > 0)
    .join(" ");

  // Note that the words are kept by the message's text, which is what they are said from, so a row drawn again, or one whose thread came again as new objects, says them without reading the markdown anew, which on Hermes was most of an Inbox delivery's hold; the oldest kept goes once the bound is reached.
  if (plainWordsKept.size >= PLAIN_WORDS_KEPT) {
    const oldest = plainWordsKept.keys().next();

    if (oldest.done !== true) plainWordsKept.delete(oldest.value);
  }

  plainWordsKept.set(text, said);

  return said;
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
