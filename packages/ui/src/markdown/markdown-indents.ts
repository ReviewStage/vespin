import type { Root as MarkdownRoot, PhrasingContent, RootContent } from "mdast";

const NEWLINE = "\n";
const SOURCE_LINE = /\r\n?|\n/u;
const QUOTE_MARKER = /^[ \t]*> ?/u;
const INDENT = /^[ \t]+/u;
const TAB = "\t";
const HELD_SPACE = " ";
const TAB_WIDTH = 4;

interface MarkdownSource {
  readonly value?: unknown;
}

function indentOf(line: string, quotes: number): string {
  let rest = line;

  for (let depth = 0; depth < quotes; depth += 1) rest = rest.replace(QUOTE_MARKER, "");

  const indent = INDENT.exec(rest)?.[0] ?? "";

  return [...indent]
    .map((each) => (each === TAB ? HELD_SPACE.repeat(TAB_WIDTH) : HELD_SPACE))
    .join("");
}

interface LineState {
  line: number;
  atLineStart: boolean;
}

function keptInLine(
  children: PhrasingContent[],
  lines: readonly string[],
  quotes: number,
  state: LineState,
): void {
  const indent = () => indentOf(lines[state.line - 1] ?? "", quotes);

  for (let at = 0; at < children.length; at += 1) {
    const node = children[at];

    if (node === undefined) continue;

    if (node.position !== undefined) state.line = node.position.start.line;

    if (node.type === "break") {
      state.line += 1;
      state.atLineStart = true;
      continue;
    }

    if (node.type === "text") {
      node.value = node.value
        .split(NEWLINE)
        .map((part, index) => {
          if (index > 0) state.line += 1;

          return index > 0 || state.atLineStart ? `${indent()}${part}` : part;
        })
        .join(NEWLINE);
    } else if ("children" in node) {
      keptInLine(node.children, lines, quotes, state);
    } else if (state.atLineStart) {
      children.splice(at, 0, { type: "text", value: indent() });
      at += 1;
    }

    state.atLineStart = false;

    if (node.position !== undefined) state.line = node.position.end.line;
  }
}

function keptIn(node: MarkdownRoot | RootContent, lines: readonly string[], quotes: number): void {
  if (node.type === "paragraph") {
    if (node.position === undefined) return;
    const state: LineState = { line: node.position.start.line, atLineStart: false };

    keptInLine(node.children, lines, quotes, state);

    return;
  }

  if (node.type !== "root" && node.type !== "blockquote") return;
  const inner = node.type === "blockquote" ? quotes + 1 : quotes;

  for (const child of node.children) keptIn(child, lines, inner);
}

export const keptLineIndents = () => (tree: MarkdownRoot, file: MarkdownSource) => {
  keptIn(tree, String(file.value ?? "").split(SOURCE_LINE), 0);
};
