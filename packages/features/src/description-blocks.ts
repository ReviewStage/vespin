import { diffChars } from "diff";
import type { Nodes, Root } from "mdast";
import { textChange } from "./description-comment-anchor.js";
import { DESCRIPTION_COMMENT_BOUNDS } from "./description-comment-wire.js";
import { keptMarkdownTree, markdownTree } from "./markdown-tree.js";

export interface DescriptionBlock {
  readonly from: number;
  readonly to: number;
  readonly drawn: string;
  readonly quote: string | undefined;
}

export const DESCRIPTION_HEAD_MOST = 4000;

const BYTE_ORDER_MARK = "﻿";

const BLOCK_PARENTS: ReadonlySet<string> = new Set([
  "list",
  "listItem",
  "blockquote",
  "table",
  "tableRow",
]);

function plainWords(node: Nodes): string {
  if (node.type === "text" || node.type === "inlineCode" || node.type === "code") return node.value;

  if (node.type === "image" || node.type === "imageReference") return node.alt ?? "";

  if (node.type === "break") return "\n";

  if (!("children" in node)) return "";
  const parts = node.children.map((child: Nodes) => plainWords(child));

  if (node.type === "tableRow") return parts.join("\t");

  return parts.join(BLOCK_PARENTS.has(node.type) ? "\n" : "");
}

function referenced(node: Nodes): readonly string[] {
  const inner =
    "children" in node ? node.children.flatMap((child: Nodes) => referenced(child)) : [];

  return node.type === "linkReference" || node.type === "imageReference"
    ? [node.identifier, ...inner]
    : inner;
}

export function descriptionHead(text: string): string {
  if (text.length <= DESCRIPTION_HEAD_MOST) return text;
  const end = text.lastIndexOf("\n\n", DESCRIPTION_HEAD_MOST);

  return text.slice(0, end > 0 ? end : DESCRIPTION_HEAD_MOST);
}

export function descriptionBlocks(text: string): readonly DescriptionBlock[] {
  return blocksIn(text, keptMarkdownTree(text));
}

export function descriptionHeadBlocks(text: string): readonly DescriptionBlock[] {
  const head = descriptionHead(text);

  return blocksIn(head, markdownTree(head));
}

export function descriptionBlocksIn(text: string, tree: Root): readonly DescriptionBlock[] {
  return blocksIn(text, tree);
}

function blocksIn(text: string, tree: Root): readonly DescriptionBlock[] {
  const nodes = tree.children;
  const shift = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0;

  const spans = nodes.flatMap((node) => {
    const from = node.position?.start.offset;
    const to = node.position?.end.offset;

    return from === undefined || to === undefined
      ? []
      : [{ node, from: from + shift, to: to + shift }];
  });

  const definitions = new Map<string, string>();

  for (const { node, from, to } of spans) {
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, text.slice(from, to));
  }

  return spans
    .filter(({ node }) => node.type !== "definition")
    .map(({ node, from, to }) => {
      const quote =
        node.type === "html"
          ? ""
          : plainWords(node).trim().slice(0, DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS);

      const used = [...new Set(referenced(node))].flatMap((label) => definitions.get(label) ?? []);
      const after = used.length === 0 ? "" : `\n\n${used.join("\n")}`;

      return { from, to, drawn: `${text.slice(from, to)}${after}`, quote: quote || undefined };
    });
}

const OBJECT_CHARACTER = "\uFFFC";

const MOST_DRAWN_EDITS = 4000;

const NOWHERE = -1;

interface SeenLetters {
  readonly text: string;
  readonly at: readonly number[];
  readonly until: readonly number[];
}

function seenLetters(markdown: string): SeenLetters {
  let text = "";
  const at: number[] = [];
  const until: number[] = [];

  const shift = markdown.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0;

  const visit = (node: Nodes) => {
    if (node.type === "text" || node.type === "inlineCode" || node.type === "code") {
      const start = (node.position?.start.offset ?? 0) + shift;
      const written = markdown.slice(start, (node.position?.end.offset ?? 0) + shift);

      const lead =
        node.type === "text" && written !== node.value ? NOWHERE : written.indexOf(node.value);

      const end = (node.position?.end.offset ?? 0) + shift;

      for (let index = 0; index < node.value.length; index += 1) {
        at.push(lead === NOWHERE ? start : start + lead + index);
        until.push(lead === NOWHERE ? end : start + lead + index + 1);
      }

      text += node.value;
    } else if ("children" in node) {
      for (const child of node.children) visit(child);
    }

    if (
      node.type === "break" ||
      node.type === "paragraph" ||
      node.type === "heading" ||
      node.type === "code"
    ) {
      text += "\n";
      at.push(NOWHERE);
      until.push(NOWHERE);
    }
  };

  visit(markdownTree(markdown));

  return { text, at, until };
}

function drawnLetters(drawn: string, markdown: string, from: number, to: number) {
  const seen = seenLetters(markdown);
  const parts = diffChars(drawn, seen.text, { maxEditLength: MOST_DRAWN_EDITS }) ?? [];
  const written: number[] = [];
  let at = 0;
  let there = 0;

  for (const part of parts) {
    const length = part.value.length;

    for (let index = 0; !part.added && !part.removed && index < length; index += 1) {
      const place = seen.at[there + index] ?? NOWHERE;

      if (at + index >= from && at + index < to && place !== NOWHERE) written.push(place);
    }

    if (!part.added) at += length;

    if (!part.removed) there += length;
  }

  return written.length === 0
    ? undefined
    : { from: Math.min(...written), to: Math.max(...written) + 1 };
}

interface LettersPlaced {
  readonly placed: Int32Array;
  readonly wholes: readonly WholeNode[];
}

interface WholeNode {
  readonly from: number;
  readonly to: number;
  readonly drawnFrom: number;
  drawnTo: number;
}

function lettersPlaced(markdown: string, drawn: string): LettersPlaced {
  const placed = new Int32Array(markdown.length).fill(NOWHERE);
  const wholes = new Map<number, WholeNode>();

  const seen = seenLetters(markdown);
  const parts = diffChars(seen.text, drawn, { maxEditLength: MOST_DRAWN_EDITS }) ?? [];
  let at = 0;
  let there = 0;

  for (const part of parts) {
    const length = part.value.length;

    for (let index = 0; !part.added && !part.removed && index < length; index += 1) {
      const place = seen.at[at + index] ?? NOWHERE;
      const end = seen.until[at + index] ?? NOWHERE;
      const drawnAt = there + index;

      if (place === NOWHERE) continue;

      if (end === place + 1) {
        placed[place] = drawnAt;
        continue;
      }

      const whole = wholes.get(place);

      if (whole === undefined) {
        wholes.set(place, { from: place, to: end, drawnFrom: drawnAt, drawnTo: drawnAt + 1 });
      } else {
        whole.drawnTo = drawnAt + 1;
      }
    }

    if (!part.added) at += length;

    if (!part.removed) there += length;
  }

  return { placed, wholes: [...wholes.values()] };
}

export function drawnSpan(
  drawn: string,
  markdown: string,
  from: number,
  to: number,
): { readonly from: number; readonly to: number; readonly quote: string } | undefined {
  const quote = drawn.slice(from, to).replaceAll(OBJECT_CHARACTER, "").trim();

  const span =
    quote === ""
      ? undefined
      : (textChange(drawn, markdown)({ from, to }) ?? drawnLetters(drawn, markdown, from, to));

  if (span === undefined) return undefined;

  return { ...span, quote: quote.slice(0, DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS) };
}

export function drawnSpans(
  markdown: string,
  drawn: string,
  spans: readonly { readonly from: number; readonly to: number }[],
): readonly ({ readonly from: number; readonly to: number } | undefined)[] {
  const { placed, wholes } = lettersPlaced(markdown, drawn);
  let moved: ReturnType<typeof textChange> | undefined;

  return spans.map((span) => {
    let from = Number.POSITIVE_INFINITY;
    let to = NOWHERE;

    for (let at = Math.max(0, span.from); at < Math.min(span.to, placed.length); at += 1) {
      const there = placed[at] ?? NOWHERE;

      if (there === NOWHERE) continue;
      from = Math.min(from, there);
      to = Math.max(to, there + 1);
    }

    for (const whole of wholes) {
      if (whole.from >= span.to || whole.to <= span.from) continue;
      from = Math.min(from, whole.drawnFrom);
      to = Math.max(to, whole.drawnTo);
    }

    if (to !== NOWHERE) return { from, to };
    moved ??= textChange(markdown, drawn);

    return moved(span);
  });
}
