import { fileName } from "@repo/features/code-ref-words";
import type { CodeRef } from "@repo/features/task-wire";
import type { SnippetLines } from "./code-snippet-model.js";

function isPointed(ref: CodeRef, line: number): boolean {
  if (ref.startLine === undefined || ref.endLine === undefined) return false;

  return line >= ref.startLine && line <= ref.endLine;
}

export function copiedLines(code: SnippetLines): string {
  const kept = code.lines.filter(
    (_line, at) => code.ref.startLine === undefined || isPointed(code.ref, code.firstLine + at),
  );

  return kept.join("\n");
}

export function fileFolder(path: string): string | undefined {
  return path.slice(0, -fileName(path).length - 1) || undefined;
}
