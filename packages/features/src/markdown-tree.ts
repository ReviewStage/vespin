import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

const KEPT_MOST = 4;

const KEPT = new Map<string, Root>();

export function markdownTree(text: string): Root {
  return fromMarkdown(text, {
    extensions: [gfm({ singleTilde: false })],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

export function markdownTreeKept(text: string): boolean {
  return KEPT.has(text);
}

export function keptMarkdownTree(text: string): Root {
  const kept = KEPT.get(text);

  if (kept !== undefined) {
    KEPT.delete(text);
    KEPT.set(text, kept);

    return kept;
  }

  const tree = markdownTree(text);
  keepMarkdownTree(text, tree);

  return tree;
}

export function keepMarkdownTree(text: string, tree: Root): void {
  KEPT.delete(text);
  KEPT.set(text, tree);
  const oldest = KEPT.size > KEPT_MOST ? KEPT.keys().next().value : undefined;

  if (oldest !== undefined) KEPT.delete(oldest);
}
