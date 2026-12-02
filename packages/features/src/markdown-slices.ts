import type { Nodes, Root } from "mdast";
import { markdownTree } from "./markdown-tree.js";

const SLICE_MOST = 3000;

const BYTE_ORDER_MARK = "\uFEFF";

const UNCUT_MARKS = ["]:", "<!--", "<pre", "<script", "<style", "<textarea", "<?", "<![CDATA["];

const BLOCK_OPENS = /^(#{1,6}(?:[ \t]|$)|(?:\*[ \t]*){3,}$|(?:-[ \t]*){3,}$|(?:_[ \t]*){3,}$)/;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

export function markdownSliceStarts(text: string): readonly number[] {
  if (text.length <= SLICE_MOST || UNCUT_MARKS.some((mark) => text.includes(mark))) return [0];
  const starts = [0];
  let fence: string | undefined;
  let blank = false;
  let at = 0;

  while (at < text.length) {
    const end = text.indexOf("\n", at);
    const next = end === -1 ? text.length : end + 1;
    const line = text.slice(at, end === -1 ? text.length : end).replace(/\r$/, "");
    const opened = FENCE.exec(line)?.[1];

    if (fence !== undefined) {
      if (opened !== undefined && opened[0] === fence[0] && opened.length >= fence.length) {
        fence = undefined;
      }
    } else if (opened !== undefined) {
      fence = opened;
    } else if (blank && BLOCK_OPENS.test(line) && at - (starts.at(-1) ?? 0) >= SLICE_MOST) {
      starts.push(at);
    }

    blank = fence === undefined && line.trim() === "";
    at = next;
  }

  return starts;
}

function shifted(node: Nodes, offset: number, lines: number): void {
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

export function markdownSliceTree(text: string, from: number, to: number): Root {
  const tree = markdownTree(text.slice(from, to));

  if (from > 0) {
    const mark = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0;
    const lines = text.slice(0, from).split("\n").length - 1;

    for (const child of tree.children) shifted(child, from - mark, lines);
  }

  return tree;
}

export function joinedMarkdownTree(slices: readonly Root[], text: string): Root {
  const lines = text.split("\n");

  return {
    type: "root",
    children: slices.flatMap((slice) => slice.children),
    position: {
      start: { line: 1, column: 1, offset: 0 },
      end: {
        line: lines.length,
        column: (lines.at(-1) ?? "").length + 1,
        offset: text.length - (text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0),
      },
    },
  };
}
