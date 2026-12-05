import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

const KEPT_CHARACTERS_MOST = 500_000;

const KEPT = { trees: new Map<string, Root>(), characters: 0 };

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
