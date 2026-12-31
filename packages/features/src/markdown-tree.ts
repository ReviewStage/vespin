import type { Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

const DEFINITION_LINKS_WORDS_ABOVE = /\]:/;

const CHARACTERS_OFFSETS_SKIP = /[\r\uFEFF]/;

const BLANK_LINE_ENDS = /\n[ \t]*\n$/;

const FENCE_MARK = /[`~]/;

const GROWING_MOST = 8;

const KEPT_CHARACTERS_MOST = 500_000;

const KEPT = { trees: new Map<string, Root>(), characters: 0 };

let growing: readonly string[] = [];

export function markdownTree(text: string): Root {
  return fromMarkdown(text, {
    extensions: [gfm({ singleTilde: false })],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

export function markdownTreeKept(text: string): boolean {
  return KEPT.trees.has(text);
}

export function keepMarkdownTree(text: string, tree: Root): void {
  if (KEPT.trees.delete(text)) KEPT.characters -= text.length;
  KEPT.trees.set(text, tree);
  KEPT.characters += text.length;

  for (const oldest of KEPT.trees.keys()) {
    if (KEPT.characters <= KEPT_CHARACTERS_MOST || oldest === text) return;
    KEPT.trees.delete(oldest);
    KEPT.characters -= oldest.length;
  }
}

export function keptMarkdownTree(text: string): Root {
  const kept = KEPT.trees.get(text);
  const tree = kept ?? markdownTree(text);
  keepMarkdownTree(text, tree);

  return tree;
}

export function shifted(node: Nodes, offset: number, lines: number): void {
  const { position } = node;

  if (position !== undefined) {
    position.start = {
      ...position.start,
      line: position.start.line + lines,
      offset: (position.start.offset ?? 0) + offset,
    };
    position.end = {
      ...position.end,
      line: position.end.line + lines,
      offset: (position.end.offset ?? 0) + offset,
    };
  }

  if ("children" in node) for (const child of node.children) shifted(child, offset, lines);
}

function blankLineClosesAllOf({ type, position }: Nodes, text: string): boolean {
  if (type === "code") return FENCE_MARK.test(text.charAt(position?.start.offset ?? 0));

  return type === "paragraph" || type === "heading" || type === "thematicBreak" || type === "table";
}

function lastBlockReadAlone(text: string, tree: Root): number {
  return tree.children.findLastIndex(({ position }, index) => {
    const above = tree.children[index - 1];
    const end = above?.position?.end.offset;

    if (position?.start.offset === undefined || above === undefined || end === undefined) {
      return false;
    }

    const line = position.start.offset - (position.start.column - 1);

    return blankLineClosesAllOf(above, text) && BLANK_LINE_ENDS.test(text.slice(end, line));
  });
}

function grownTree(before: string, tree: Root, text: string): Root {
  const last = lastBlockReadAlone(before, tree);
  const start = tree.children[last]?.position?.start;

  if (start?.offset === undefined) return markdownTree(text);
  const offset = start.offset - (start.column - 1);
  const grown = markdownTree(text.slice(offset));
  shifted(grown, offset, start.line - 1);

  return {
    ...grown,
    children: [...tree.children.slice(0, last), ...grown.children],
    position: {
      start: { line: 1, column: 1, offset: 0 },
      end: grown.position?.end ?? start,
    },
  };
}

export function growingMarkdownTree(text: string): Root {
  const blocksReadAlone =
    !DEFINITION_LINKS_WORDS_ABOVE.test(text) && !CHARACTERS_OFFSETS_SKIP.test(text);

  if (markdownTreeKept(text) || !blocksReadAlone) return keptMarkdownTree(text);
  const before = growing.find((words) => text.startsWith(words) && markdownTreeKept(words));
  const held = before === undefined ? undefined : KEPT.trees.get(before);

  const tree =
    before === undefined || held === undefined ? markdownTree(text) : grownTree(before, held, text);

  keepMarkdownTree(text, tree);

  const others = growing.filter((words) => words !== before && markdownTreeKept(words));
  growing = [text, ...others].slice(0, GROWING_MOST);

  return tree;
}
