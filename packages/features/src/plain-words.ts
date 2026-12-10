import { INLINE_SPAN, readInline } from "./composer-markdown.js";
import { fenceOpened } from "./markdown-fence.js";
import { linkLabels } from "./mention-link.js";
import { namedPlainLinks, type PlainLinkNames } from "./place-chip-model.js";

const LINE_MARKS = /^(?:#{1,6}|>|[-*+]|\d+[.)])\s+/u;

const STORED_TITLE_MARKS = /^(?:#{1,6}|>|[-*+])\s+/u;

const STRAY_MARKS = /\*\*|`/gu;

const CUT_MARK = "…";

const PLAIN_WORDS_KEPT = 1000;

const plainWordsKept = new Map<string, string>();

function firstLineTitle(text: string, marks: RegExp, links: PlainLinkNames | undefined): string {
  const first = text
    .split("\n")
    .find((line) => line.trim().length > 0 && fenceOpened(line.trimStart()) === undefined);

  if (first === undefined) return "";
  const said = plainLine(first, marks);

  return links === undefined ? said : namedPlainLinks(said, links);
}

export function cardTitle(text: string, links?: PlainLinkNames): string {
  return firstLineTitle(text, LINE_MARKS, links);
}

export function storedTitle(title: string, links?: PlainLinkNames): string {
  return firstLineTitle(title, STORED_TITLE_MARKS, links);
}

const LINK_READ = {
  OUTSIDE: "outside",
  LABEL: "label",
  ADDRESS: "address",
} as const;

type LinkRead = (typeof LINK_READ)[keyof typeof LINK_READ];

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

function cutLinkNamed(line: string): string {
  if (!line.endsWith(CUT_MARK)) return line;
  const cut = line.slice(0, -CUT_MARK.length);
  const link = openLink(cut);

  return link === undefined ? line : `${cut.slice(0, link.at)}${link.label}${CUT_MARK}`;
}

function plainLine(line: string, marks: RegExp): string {
  const words = linkLabels(cutLinkNamed(line.trim().replace(marks, "")));

  return readInline(words, [])
    .map((span) => {
      const said = words.slice(span.from, span.to);
      const marked = span.kind === INLINE_SPAN.WORDS && span.marks.length > 0;

      return marked ? said : said.replace(STRAY_MARKS, "");
    })
    .join("")
    .trim();
}

export function plainWords(text: string): string {
  const kept = plainWordsKept.get(text);

  if (kept !== undefined) return kept;

  const said = text
    .split("\n")
    .filter((line) => fenceOpened(line.trimStart()) === undefined)
    .map((line) => plainLine(line, LINE_MARKS))
    .filter((line) => line.length > 0)
    .join(" ");

  if (plainWordsKept.size >= PLAIN_WORDS_KEPT) {
    const oldest = plainWordsKept.keys().next();

    if (oldest.done !== true) plainWordsKept.delete(oldest.value);
  }

  plainWordsKept.set(text, said);

  return said;
}

export function cutLine(words: string, max: number): string {
  if (words.length <= max) return words;

  const cut = words.slice(0, max - CUT_MARK.length);
  const link = openLink(cut);

  return `${(link === undefined ? cut : cut.slice(0, link.at)).trimEnd()}${CUT_MARK}`;
}
