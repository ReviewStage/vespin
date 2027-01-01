import { diffChars } from "diff";
import type { Code, Html, Image, InlineCode, Nodes, Text } from "mdast";
import { markdownTree } from "./markdown-tree.js";

const UNSEEN = /[\s\u200B\u2060\u2063\uFFFC]/u;

const PLAIN_SPACE = /[ \t\r\n]/;

const CHIP = /\uFFFC[^\uFFFC]*\uFFFC/gu;

const REFERENCE = /^\s*(&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);)/i;

const AMPERSAND = /^&(?:amp|#38|#x26);$/i;

const REFERENCE_MOST = 40;

const CHIP_SOURCE: ReadonlySet<Nodes["type"]> = new Set([
  "link",
  "linkReference",
  "inlineCode",
  "image",
]);

const CODE_OPENING = { code: /^[`~]{3,}[^\n]*\n/, inlineCode: /^`+/ } as const;

const INLINE: ReadonlySet<Nodes["type"]> = new Set([
  "strong",
  "emphasis",
  "delete",
  "link",
  "linkReference",
  "inlineCode",
  "image",
]);

export interface MarkdownSelection {
  readonly markdown: string;
  readonly shown: string;
  readonly from: number;
  readonly to: number;
}

interface Letter {
  readonly start: number;
  readonly end: number;
  readonly path: readonly Nodes[];
}

interface Span {
  readonly first: number;
  readonly last: number;
}

interface ReadWords {
  readonly text: string;
  readonly letters: readonly Letter[];
  readonly spans: ReadonlyMap<Nodes, Span>;
}

function startOf(node: Nodes): number {
  return node.position?.start.offset ?? 0;
}

function endOf(node: Nodes): number {
  return node.position?.end.offset ?? 0;
}

function valueStart(markdown: string, node: Text | Html | Image | InlineCode | Code): number {
  if (node.type === "text" || node.type === "html") return startOf(node);

  if (node.type === "image") return startOf(node) + "![".length;
  const opening = CODE_OPENING[node.type].exec(markdown.slice(startOf(node), endOf(node)));

  return startOf(node) + (opening?.[0].length ?? 0);
}

function referenceAt(
  markdown: string,
  at: number,
  letter: string,
): { readonly start: number; readonly end: number } | undefined {
  if (letter !== "&" && markdown.charAt(at) === letter) return undefined;
  const [whole, reference] = REFERENCE.exec(markdown.slice(at, at + REFERENCE_MOST)) ?? [];

  if (whole === undefined || reference === undefined) return undefined;

  if (letter === "&" && !AMPERSAND.test(reference)) return undefined;
  const end = at + whole.length;

  return { start: end - reference.length, end };
}

function readWords(markdown: string, seen: string): ReadWords {
  const letters: Letter[] = [];
  const spans = new Map<Nodes, Span>();
  let text = "";

  const read = (node: Nodes, above: readonly Nodes[]) => {
    const path = [...above, node];
    const first = letters.length;

    if (
      node.type === "text" ||
      node.type === "inlineCode" ||
      node.type === "code" ||
      (node.type === "html" && seen.includes(seenWords(node.value))) ||
      (node.type === "image" && node.alt && seen.includes(seenWords(node.alt)))
    ) {
      const value = node.type === "image" ? (node.alt ?? "") : node.value;
      let at = valueStart(markdown, node);

      for (let index = 0; index < value.length; index += 1) {
        const letter = value.charAt(index);

        const reference =
          node.type === "text" && !PLAIN_SPACE.test(letter)
            ? referenceAt(markdown, at, letter)
            : undefined;

        if (reference !== undefined) at = reference.end;

        if (UNSEEN.test(letter)) continue;

        if (reference !== undefined) {
          letters.push({ ...reference, path });
          text += letter;
          continue;
        }

        const found = markdown.indexOf(letter, at);
        const place = found < 0 || found >= endOf(node) ? at : found;
        const escaped = node.type === "text" && place > at && markdown.charAt(place - 1) === "\\";
        letters.push({ start: escaped ? place - 1 : place, end: place + 1, path });
        text += letter;
        at = place + 1;
      }
    } else if ("children" in node) {
      for (const child of node.children) read(child, path);
    }

    if (letters.length > first) spans.set(node, { first, last: letters.length - 1 });
  };

  read(markdownTree(markdown), []);

  return { text, letters, spans };
}

function seenPlaces(shown: string, from: number, to: number): readonly number[] {
  const places: number[] = [];

  for (let index = from; index < to; index += 1) {
    if (!UNSEEN.test(shown.charAt(index))) places.push(index);
  }

  return places;
}

function seenWords(words: string): string {
  return seenPlaces(words, 0, words.length)
    .map((index) => words.charAt(index))
    .join("");
}

function drawnLetters(shown: string, text: string): readonly (number | undefined)[] {
  const places = seenPlaces(shown, 0, shown.length);
  const drawn = Array.from<number | undefined>({ length: shown.length });
  let place = 0;
  let letter = 0;

  for (const { value, added, removed } of diffChars(text, seenWords(shown))) {
    if (!added && !removed) {
      for (let step = 0; step < value.length; step += 1) {
        const index = places[place + step];

        if (index !== undefined) drawn[index] = letter + step;
      }
    }

    if (!removed) place += value.length;

    if (!added) letter += value.length;
  }

  return drawn;
}

function innerStart(node: Nodes, letters: readonly Letter[], { first }: Span): number {
  const child = "children" in node ? node.children[0] : undefined;

  return child === undefined ? (letters[first]?.start ?? startOf(node)) : startOf(child);
}

function innerEnd(node: Nodes, letters: readonly Letter[], { last }: Span): number {
  const child = "children" in node ? node.children.at(-1) : undefined;

  return child === undefined ? (letters[last]?.end ?? endOf(node)) : endOf(child);
}

function chipSpan(
  shown: string,
  place: number,
  drawn: readonly (number | undefined)[],
  { letters, spans }: ReadWords,
): Span | undefined {
  const chips = [...shown.matchAll(CHIP)];

  const at = chips.findIndex(
    ({ index, 0: words }) => index <= place && place < index + words.length,
  );

  const chip = chips[at];

  if (chip === undefined) return undefined;

  const aligned = drawn
    .slice(chip.index, chip.index + chip[0].length)
    .map((letter) =>
      letter === undefined
        ? undefined
        : letters[letter]?.path.findLast((node) => CHIP_SOURCE.has(node.type)),
    )
    .map((node) => (node === undefined ? undefined : spans.get(node)))
    .find((span) => span !== undefined);

  if (aligned !== undefined) return aligned;

  const before = drawn.slice(0, chip.index).findLastIndex((letter) => letter !== undefined);
  const first = (drawn[before] ?? -1) + 1;
  const last = drawn.slice(chip.index).find((letter) => letter !== undefined) ?? letters.length;

  const sources = new Set(
    letters
      .slice(first, last)
      .map(({ path }) => path.find((node) => CHIP_SOURCE.has(node.type)))
      .filter((node) => node !== undefined),
  );

  const unnamedBefore = chips.slice(0, at).filter(({ index }) => index > before).length;
  const source = [...sources][unnamedBefore];

  return source === undefined ? undefined : spans.get(source);
}

export function selectedMarkdown({ markdown, shown, from, to }: MarkdownSelection): string {
  const picked = seenPlaces(shown, from, to);
  const [firstShown] = picked;
  const lastShown = picked.at(-1);

  if (firstShown === undefined || lastShown === undefined) return "";

  if (seenPlaces(shown, 0, from).length === 0 && seenPlaces(shown, to, shown.length).length === 0)
    return markdown;

  const read = readWords(markdown, seenWords(shown));
  const { text, letters, spans } = read;
  const drawn = drawnLetters(shown, text);
  const before = drawn.slice(0, firstShown).findLast((letter) => letter !== undefined) ?? -1;
  const after = drawn.slice(lastShown + 1).find((letter) => letter !== undefined) ?? letters.length;
  const start = chipSpan(shown, firstShown, drawn, read)?.first ?? drawn[firstShown] ?? before + 1;
  const end = chipSpan(shown, lastShown, drawn, read)?.last ?? drawn[lastShown] ?? after - 1;
  const first = letters[start];
  const last = letters[end];

  if (first === undefined || last === undefined || start > end)
    return shown.slice(from, to).replaceAll("\uFFFC", "");

  const block = first.path.findLast((node) => !INLINE.has(node.type) && node.type !== "text");
  const holdsBlock = block !== undefined && end >= (spans.get(block)?.last ?? 0);
  let opening = "";
  let closing = "";
  let indent = 0;

  for (const node of first.path) {
    const span = spans.get(node);

    if (span === undefined || node.type === "text") continue;

    const opens =
      INLINE.has(node.type) ||
      (holdsBlock && start === span.first && (node.type !== "tableCell" || end > span.last)) ||
      (node.type === "code" && end > span.last);

    if (!opens) continue;
    opening += markdown.slice(startOf(node), innerStart(node, letters, span));

    if (node.type === "listItem" && indent === 0) indent = (node.position?.start.column ?? 1) - 1;
  }

  for (const node of last.path) {
    const span = spans.get(node);

    if (span === undefined) continue;

    const closes =
      INLINE.has(node.type) ||
      (node.type === "code" && end === span.last && start <= span.first) ||
      (node.type === "code" && start < span.first) ||
      (node.type === "tableCell" && end === span.last && start < span.first);

    if (closes) closing = markdown.slice(innerEnd(node, letters, span), endOf(node)) + closing;
  }

  const body = markdown.slice(first.start, last.end);

  return `${opening}${indent === 0 ? body : body.replaceAll(`\n${" ".repeat(indent)}`, "\n")}${closing}`;
}
