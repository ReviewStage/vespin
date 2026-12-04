import { linkTarget } from "@repo/features/link-grammar";
import { keptBlankLines } from "@repo/features/reply-quote";
import { withoutTrailingNewlines } from "@repo/features/trailing-newlines";
import { type ReactNode, useCallback } from "react";

const NEWLINE = "\n";
const BLOCK_GAP = "\n\n";

const WRITTEN = new WeakMap<Element, string>();

const STRONG_DELIMITER = "**";

const MARK_DELIMITER: ReadonlyMap<string, string> = new Map([
  ["STRONG", STRONG_DELIMITER],
  ["B", STRONG_DELIMITER],
  ["EM", "*"],
  ["I", "*"],
  ["DEL", "~~"],
  ["S", "~~"],
]);

const BLOCK_TAGS: ReadonlySet<string> = new Set([
  "P",
  "DIV",
  "SECTION",
  "ARTICLE",
  "HEADER",
  "FOOTER",
  "FIGURE",
  "DETAILS",
  "SUMMARY",
  "TABLE",
]);

const HEADING_TAGS: ReadonlySet<string> = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);

const HEARD_ONLY_CLASS = "ui-visually-hidden";

const MARK_SPECIAL = /[\\*~[\]]/gu;

const MARK_SELECTOR = "strong, b, em, i, del, s, a";

interface Inside {
  readonly code: boolean;
  readonly marked: boolean;
}

const SAFE_LINK = /^(?:https?:\/\/|mailto:)/iu;

function clipped(text: Text, range: Range): string {
  const from = text === range.startContainer ? range.startOffset : 0;
  const to = text === range.endContainer ? range.endOffset : text.length;

  return text.data.slice(from, to);
}

function wrapped(words: string, delimiter: string): string {
  const inner = words.trim();

  if (inner === "") return words;
  const lead = words.slice(0, words.length - words.trimStart().length);
  const trail = words.slice(words.trimEnd().length);

  return `${lead}${delimiter}${inner}${delimiter}${trail}`;
}

function longestTicks(words: string): number {
  return Math.max(0, ...[...words.matchAll(/`+/gu)].map((run) => run[0].length));
}

function codeSpan(words: string): string {
  if (words.trim() === "") return words;
  const fence = "`".repeat(longestTicks(words) + 1);
  const pad = words.startsWith("`") || words.endsWith("`") ? " " : "";

  return `${fence}${pad}${words}${pad}${fence}`;
}

function fencedBlock(code: string): string {
  const fence = "`".repeat(Math.max(3, longestTicks(code) + 1));

  return `${BLOCK_GAP}${fence}${NEWLINE}${withoutTrailingNewlines(code)}${NEWLINE}${fence}${BLOCK_GAP}`;
}

function block(words: string): string {
  const inner = words.trim();

  return inner === "" ? "" : `${BLOCK_GAP}${inner}${BLOCK_GAP}`;
}

function lines(words: string): string {
  return keptBlankLines(words, 0).trim();
}

function leftOut(element: Element): boolean {
  if (element.getAttribute("aria-hidden") === "true") return true;

  if (element.classList.contains(HEARD_ONLY_CLASS)) return true;
  const style = getComputedStyle(element);

  return (style.userSelect || style.webkitUserSelect) === "none";
}

const LINE_BOXES: ReadonlySet<string> = new Set(["block", "flex", "grid", "list-item"]);

function linedCode(element: Element, words: string): string {
  if (words === "" || words.endsWith(NEWLINE)) return words;

  return LINE_BOXES.has(getComputedStyle(element).display) ? `${words}${NEWLINE}` : words;
}

function childrenWritten(parent: Node, range: Range, inside: Inside): string {
  let words = "";

  for (const child of parent.childNodes) words += written(child, range, inside);

  return words;
}

function listWritten(list: Element, range: Range, inside: Inside): string {
  const ordered = list.tagName === "OL";
  let number = Number(list.getAttribute("start") ?? "1") || 1;
  const items: string[] = [];

  for (const item of list.children) {
    if (item.tagName !== "LI") continue;
    const marker = ordered ? `${number}. ` : "- ";
    number += 1;

    if (!range.intersectsNode(item)) continue;
    const words = lines(childrenWritten(item, range, inside));

    if (words !== "")
      items.push(`${marker}${words.replaceAll(NEWLINE, `\n${" ".repeat(marker.length)}`)}`);
  }

  return block(items.join(NEWLINE));
}

function linkWritten(element: Element, words: string): string {
  const href = element.getAttribute("href");

  if (href === null || !SAFE_LINK.test(href) || words.trim() === "") return words;

  return `[${words}](${linkTarget(href)})`;
}

function elementWritten(element: Element, range: Range, inside: Inside): string {
  const source = WRITTEN.get(element);

  if (source !== undefined) return source;

  if (leftOut(element)) return "";
  const tag = element.tagName;
  const coded = { ...inside, code: true };

  if (tag === "BR") return NEWLINE;

  if (tag === "PRE") return fencedBlock(childrenWritten(element, range, coded));

  if (tag === "UL" || tag === "OL") return listWritten(element, range, inside);

  if (tag === "CODE") {
    const code = childrenWritten(element, range, coded);

    return inside.code ? code : codeSpan(code);
  }

  const marked = inside.marked || element.matches(MARK_SELECTOR) || HEADING_TAGS.has(tag);
  const words = childrenWritten(element, range, { ...inside, marked });

  if (inside.code) return linedCode(element, words);
  const delimiter = MARK_DELIMITER.get(tag);

  if (delimiter !== undefined) return wrapped(words, delimiter);

  if (tag === "A") return linkWritten(element, words);

  if (HEADING_TAGS.has(tag)) return block(wrapped(words, STRONG_DELIMITER));

  if (tag === "BLOCKQUOTE") {
    return block(
      lines(words)
        .split(NEWLINE)
        .map((line) => (line === "" ? ">" : `> ${line}`))
        .join(NEWLINE),
    );
  }

  if (tag === "LI" || tag === "TR") return `${NEWLINE}${words.trim()}${NEWLINE}`;

  if (tag === "TD" || tag === "TH") return `${words.trim()} `;

  return BLOCK_TAGS.has(tag) ? block(words) : words;
}

function written(node: Node, range: Range, inside: Inside): string {
  if (!range.intersectsNode(node)) return "";

  if (node instanceof Text) {
    const words = clipped(node, range);

    return inside.marked && !inside.code ? words.replace(MARK_SPECIAL, "\\$&") : words;
  }

  return node instanceof Element ? elementWritten(node, range, inside) : "";
}

function insideAncestors(words: string, from: Element): string {
  let kept = words;
  let start: Element | null = from;

  for (let at: Element | null = from; at !== null; at = at.parentElement) {
    const source = WRITTEN.get(at);

    if (source === undefined) continue;
    kept = source;
    start = at.parentElement;
    break;
  }

  for (let at: Element | null = start; at !== null; at = at.parentElement) {
    const tag = at.tagName;
    const delimiter = MARK_DELIMITER.get(tag);

    if (delimiter !== undefined) kept = wrapped(kept, delimiter);
    else if (tag === "CODE") kept = at.parentElement?.tagName === "PRE" ? kept : codeSpan(kept);
    else if (tag === "PRE") return fencedBlock(kept);
    else if (tag === "A") kept = linkWritten(at, kept);
    else if (tag !== "SPAN" && tag !== "INS" && tag !== "MARK") return kept;
  }

  return kept;
}

function insideOf(node: Node): Inside {
  const element = node instanceof Element ? node : node.parentElement;

  return {
    code: (element?.closest("code, pre") ?? null) !== null,
    marked: (element?.closest(MARK_SELECTOR) ?? null) !== null,
  };
}

export function selectedMarkdown(range: Range): string {
  const common = range.commonAncestorContainer;
  const words = keptBlankLines(written(common, range, insideOf(common)), 1);

  return (
    common.parentElement === null ? words : insideAncestors(words, common.parentElement)
  ).trim();
}

export function WrittenAs({
  markdown,
  children,
}: {
  markdown: string;
  children: ReactNode;
}): React.JSX.Element {
  const hold = useCallback(
    (element: HTMLSpanElement | null) => {
      if (element !== null) WRITTEN.set(element, markdown);
    },
    [markdown],
  );

  return (
    <span ref={hold} className="contents">
      {children}
    </span>
  );
}
