import type { Definition, Nodes } from "mdast";
import { keptMarkdownTree } from "./markdown-tree.js";

const PICTURE_OPENS = "![";

const NO_PICTURES: readonly string[] = [];

function definitionsOf(node: Nodes, found: Map<string, Definition>): void {
  if (node.type === "definition" && !found.has(node.identifier)) found.set(node.identifier, node);

  if ("children" in node) for (const child of node.children) definitionsOf(child, found);
}

function picturesOf(node: Nodes, definitions: ReadonlyMap<string, Definition>): readonly string[] {
  if (node.type === "image") return [node.url];

  if (node.type === "imageReference") {
    const url = definitions.get(node.identifier)?.url;

    return url === undefined ? [] : [url];
  }

  return "children" in node
    ? node.children.flatMap((child: Nodes) => picturesOf(child, definitions))
    : [];
}

export function drawnPictureAddresses(text: string): readonly string[] {
  if (!text.includes(PICTURE_OPENS)) return NO_PICTURES;
  const tree = keptMarkdownTree(text);
  const definitions = new Map<string, Definition>();
  definitionsOf(tree, definitions);

  return [...new Set(picturesOf(tree, definitions))];
}
