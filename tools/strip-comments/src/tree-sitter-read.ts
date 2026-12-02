import { text } from "node:stream/consumers";
import { Language, type Node, Parser } from "web-tree-sitter";
import type { Comment } from "./strip.ts";

export type TreeToken = { readonly type: string; readonly depth: number; readonly text: string };

export type TreeRequest = {
  readonly wasm: string;
  readonly comments: readonly string[];
  readonly source: string;
};

export type TreeRead = {
  readonly parsed: boolean;
  readonly comments: readonly Comment[];
  readonly tokens: readonly TreeToken[];
};

const treeComments = (node: Node, types: ReadonlySet<string>, comments: Comment[]): void => {
  if (types.has(node.type)) {
    comments.push({ start: node.startIndex, end: node.endIndex, breaksLine: false });

    return;
  }

  for (const child of node.children) if (child !== null) treeComments(child, types, comments);
};

const treeTokens = (
  node: Node,
  types: ReadonlySet<string>,
  depth: number,
  tokens: TreeToken[],
): void => {
  if (types.has(node.type)) return;

  tokens.push({ type: node.type, depth, text: node.childCount === 0 ? node.text : "" });

  for (const child of node.children)
    if (child !== null) treeTokens(child, types, depth + 1, tokens);
};

const read = async (request: TreeRequest): Promise<TreeRead> => {
  await Parser.init();
  const parser = new Parser().setLanguage(await Language.load(request.wasm));
  const tree = parser.parse(request.source);

  if (tree === null) return { parsed: false, comments: [], tokens: [] };
  const types = new Set(request.comments);
  const comments: Comment[] = [];
  const tokens: TreeToken[] = [];
  treeComments(tree.rootNode, types, comments);
  treeTokens(tree.rootNode, types, 0, tokens);

  return { parsed: true, comments, tokens };
};

const request: TreeRequest = JSON.parse(await text(process.stdin));

process.stdout.write(JSON.stringify(await read(request)));
