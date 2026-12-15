import type { Root as MarkdownRoot, PhrasingContent, RootContent } from "mdast";

const NEWLINE = "\n";
const SOURCE_LINE = /\r\n?|\n/u;
const QUOTE_MARKER = /^ {0,3}> ?/u;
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
  node: PhrasingContent,
  lines: readonly string[],
  quotes: number,
  state: LineState,
): void {
  const startLine = node.position?.start.line;

  if (startLine !== undefined) state.line = startLine;

  const indent = () => indentOf(lines[state.line - 1] ?? "", quotes);

  if (node.type === "break") {
    state.line += 1;
    state.atLineStart = true;

    return;
  }

  if (node.type === "text") {
    const parts = node.value.split(NEWLINE);

    node.value = parts
      .map((part, at) => {
        if (at > 0) state.line += 1;

        return at > 0 || state.atLineStart ? `${indent()}${part}` : part;
      })
      .join(NEWLINE);

    state.atLineStart = false;

    return;
  }

  if ("children" in node) {
    for (const child of node.children) keptInLine(child, lines, quotes, state);

    return;
  }

  state.atLineStart = false;
}

function keptIn(node: MarkdownRoot | RootContent, lines: readonly string[], quotes: number): void {
  if (node.type === "paragraph") {
    if (node.position === undefined) return;
    const state: LineState = { line: node.position.start.line, atLineStart: false };

    for (const child of node.children) keptInLine(child, lines, quotes, state);

    return;
  }

  if (node.type !== "root" && node.type !== "blockquote") return;
  const inner = node.type === "blockquote" ? quotes + 1 : quotes;

  for (const child of node.children) keptIn(child, lines, inner);
}

export const keptLineIndents = () => (tree: MarkdownRoot, file: MarkdownSource) => {
  keptIn(tree, String(file.value ?? "").split(SOURCE_LINE), 0);
};
