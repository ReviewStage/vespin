import type { List, Nodes, PhrasingContent, RootContent } from "mdast";
import { fileMarkers } from "./file-marker.js";
import { markdownTree } from "./markdown-tree.js";

const BULLET = "• ";

const CLIP_TRAIL = /[\s.,;:!?…]+$/u;

const MARKDOWN_LINK = /!?\[((?:\\.|[^\]\\\n])*)\]\([^)\s]*(?:\s"[^"]*")?\)/gu;

const ESCAPE = /\\(.)/gu;

const BLANK = /\s/u;

interface ShownSpan {
  readonly start: number;
  readonly end: number;
  readonly shown: number;
}

function phrasingWords(node: PhrasingContent): string {
  switch (node.type) {
    case "text":
      return node.value.replaceAll("\n", " ");
    case "inlineCode":
      return node.value;
    case "break":
      return "\n";
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "html":
    case "footnoteReference":
      return "";
    default:
      return "children" in node ? node.children.map(phrasingWords).join("") : "";
  }
}

function wordLines(words: string): readonly string[] {
  return words
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function listItemLines(item: Nodes, mark: string): readonly string[] {
  const lines = "children" in item ? item.children.flatMap((child) => blockLines(child)) : [];
  const [first, ...rest] = lines;

  return first === undefined ? [] : [`${mark}${first}`, ...rest];
}

function listLines(list: List): readonly string[] {
  const start = list.start ?? 1;

  return list.children.flatMap((item, index) =>
    listItemLines(item, list.ordered === true ? `${start + index}. ` : BULLET),
  );
}

function blockLines(node: RootContent | Nodes): readonly string[] {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return wordLines(node.children.map(phrasingWords).join(""));
    case "blockquote":
      return node.children.flatMap((child) => blockLines(child));
    case "list":
      return listLines(node);
    case "code":
      return wordLines(node.value).slice(0, 1);
    case "table":
    case "thematicBreak":
    case "definition":
    case "footnoteDefinition":
    case "html":
      return [];
    default:
      return "children" in node ? node.children.flatMap((child) => blockLines(child)) : [];
  }
}

export function markdownPlainText(text: string): string {
  return markdownTree(text)
    .children.flatMap((node) => blockLines(node))
    .join("\n");
}

export function clippedWords(words: string, bound: number): string {
  if (words.length <= bound) return words;
  const cut = words.slice(0, bound - 1);
  const whole = /\s/u.test(words.charAt(bound - 1)) ? cut : cut.replace(/\s+\S*$/u, "");
  const kept = (whole.trim() === "" ? cut : whole).replace(CLIP_TRAIL, "");

  return `${kept}…`;
}

function shownSpans(text: string): ReadonlyMap<number, ShownSpan> {
  const links = [...text.matchAll(MARKDOWN_LINK)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    shown: (match[1] ?? "").replace(ESCAPE, "$1").length,
  }));

  const markers = fileMarkers(text)
    .filter(
      (marker) => !links.some((link) => marker.start >= link.start && marker.start < link.end),
    )
    .map((marker) => ({ start: marker.start, end: marker.end, shown: marker.name.length }));

  return new Map([...links, ...markers].map((span) => [span.start, span]));
}

function clipAt(text: string, cut: number): string {
  return `${text.slice(0, cut).replace(CLIP_TRAIL, "")}…`;
}

export function clippedMarkdownLine(text: string, bound: number): string {
  const spans = shownSpans(text);
  let shown = 0;
  let blank: number | undefined;
  let hard = 0;
  let at = 0;

  while (at < text.length) {
    const span = spans.get(at);
    const next = span === undefined ? at + 1 : span.end;
    const width = span === undefined ? 1 : span.shown;
    const isBlank = span === undefined && BLANK.test(text.charAt(at));

    if (shown + width > bound) {
      if (isBlank) return clipAt(text, at);

      if (blank !== undefined) return clipAt(text, blank);

      return clipAt(text, span === undefined || at > 0 ? hard : next);
    }

    if (isBlank) blank = at;

    shown += width;

    if (shown < bound) hard = next;

    at = next;
  }

  return text;
}
