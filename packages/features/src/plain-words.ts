import { INLINE_SPAN, readInline } from "./composer-markdown.js";
import { fenceOpened } from "./markdown-fence.js";
import {
  bareAddressesIn,
  LINK_PIECE,
  type LinkPiece,
  linkLabels,
  linkPieces,
} from "./mention-link.js";
import { namedPlainLinks, type PlainLinkNames } from "./place-chip-model.js";

const LINE_MARKS = /^(?:#{1,6}|>|[-*+]|\d+[.)])\s+/u;

const STORED_TITLE_MARKS = /^(?:#{1,6}|>|[-*+])\s+/u;

const STRAY_MARKS = /\*\*|`/gu;

const CUT_MARK = "…";

type LinkPieceOf<Kind extends LinkPiece["kind"]> = Extract<LinkPiece, { readonly kind: Kind }>;

const LINK_SLOT = "\uFFFC";

const PLAIN_WORDS_KEPT = 1000;

const plainWordsKept = new Map<string, string>();

function firstLine(text: string): string | undefined {
  return text
    .split("\n")
    .find((line) => line.trim().length > 0 && fenceOpened(line.trimStart()) === undefined);
}

export function cardTitle(text: string, links?: PlainLinkNames): string {
  const first = firstLine(text);

  if (first === undefined) return "";
  const said = plainLine(first);

  return links === undefined ? said : namedPlainLinks(said, links);
}

function addressPieces(words: string): readonly LinkPiece[] {
  const pieces: LinkPiece[] = [];
  let from = 0;

  for (const { start, end, target } of bareAddressesIn(words)) {
    pieces.push({ kind: LINK_PIECE.WORDS, words: words.slice(from, start) });
    pieces.push({ kind: LINK_PIECE.LINK, label: target, target, name: target });
    from = end;
  }

  return [...pieces, { kind: LINK_PIECE.WORDS, words: words.slice(from) }];
}

function trimmedEnds(pieces: readonly LinkPiece[]): readonly LinkPiece[] {
  const last = pieces.length - 1;

  return pieces.flatMap((piece, at): readonly LinkPiece[] => {
    if (piece.kind !== LINK_PIECE.WORDS) return [piece];
    const started = at === 0 ? piece.words.trimStart() : piece.words;
    const words = at === last ? started.trimEnd() : started;

    return words === "" ? [] : [{ ...piece, words }];
  });
}

function plainLink(link: LinkPieceOf<typeof LINK_PIECE.LINK>): LinkPiece {
  if (link.label === link.target) return link;

  return { ...link, label: strayless(link.label), name: strayless(link.name) };
}

export function storedTitlePieces(title: string): readonly LinkPiece[] {
  const first = firstLine(title);

  if (first === undefined) return [];
  const line = cutLinkNamed(first.trim().replace(STORED_TITLE_MARKS, "").replaceAll(LINK_SLOT, ""));
  const pieces = linkPieces(line);
  const links = pieces.flatMap((piece) => (piece.kind === LINK_PIECE.LINK ? [piece] : []));

  const words = strayless(
    pieces.map((piece) => (piece.kind === LINK_PIECE.WORDS ? piece.words : LINK_SLOT)).join(""),
  ).split(LINK_SLOT);

  return trimmedEnds(
    words.flatMap((said, at) => {
      const link = links[at];

      return link === undefined ? addressPieces(said) : [...addressPieces(said), plainLink(link)];
    }),
  );
}

export function storedTitle(title: string, links?: PlainLinkNames): string {
  return storedTitlePieces(title)
    .map((piece) => {
      if (piece.kind === LINK_PIECE.WORDS) return piece.words;

      return links !== undefined && piece.label === piece.target
        ? namedPlainLinks(piece.target, links)
        : piece.name;
    })
    .join("");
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

function strayless(words: string): string {
  return readInline(words, [])
    .map((span) => {
      const said = words.slice(span.from, span.to);
      const marked = span.kind === INLINE_SPAN.WORDS && span.marks.length > 0;

      return marked ? said : said.replace(STRAY_MARKS, "");
    })
    .join("");
}

function plainLine(line: string): string {
  return strayless(linkLabels(cutLinkNamed(line.trim().replace(LINE_MARKS, "")))).trim();
}

export function plainWords(text: string): string {
  const kept = plainWordsKept.get(text);

  if (kept !== undefined) return kept;

  const said = text
    .split("\n")
    .filter((line) => fenceOpened(line.trimStart()) === undefined)
    .map(plainLine)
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
