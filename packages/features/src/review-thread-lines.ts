import { DIFF_SIDE, type DiffSide, type ReviewThread } from "./agent-wire.js";
import { type DiffRow, patchHunks } from "./diff-hunks.js";

const THREAD_CONTEXT_ROWS = 3;

export const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/u;

function frozenHunk(diffHunk: string): string | undefined {
  const [header = "", ...written] = diffHunk.split("\n");
  const match = HUNK_HEADER.exec(header);

  if (match === null) return undefined;
  const lines = written.at(-1) === "" ? written.slice(0, -1) : written;
  const old = lines.filter((line) => !line.startsWith("+") && !line.startsWith("\\")).length;
  const now = lines.filter((line) => !line.startsWith("-") && !line.startsWith("\\")).length;
  const [, oldStart = "", newStart = "", scope = ""] = match;

  return [`@@ -${oldStart},${old} +${newStart},${now} @@${scope}`, ...lines].join("\n");
}

function lineOn(row: DiffRow, side: DiffSide): number | undefined {
  return side === DIFF_SIDE.LEFT ? row.oldLine : row.newLine;
}

interface PreviewRows {
  readonly kept: readonly DiffRow[];
  readonly own: readonly DiffRow[];
}

function previewRows(
  rows: readonly DiffRow[],
  thread: Pick<ReviewThread, "originalLine" | "originalStartLine" | "side" | "startSide">,
): PreviewRows {
  const { originalLine: line, originalStartLine: startLine, side } = thread;
  const found = rows.findLastIndex((row) => line !== null && lineOn(row, side) === line);
  const end = found === -1 ? rows.length - 1 : found;
  const startSide = thread.startSide ?? side;

  const first = rows.findIndex(
    (row, at) => at <= end && startLine !== null && lineOn(row, startSide) === startLine,
  );

  const start = first === -1 ? end : first;

  return {
    kept: rows.slice(Math.max(0, start - THREAD_CONTEXT_ROWS), end + 1),
    own: rows.slice(start, end + 1),
  };
}

export interface ThreadLines {
  readonly header: string;
  readonly rows: readonly DiffRow[];
  readonly kept: readonly DiffRow[];
  readonly own: readonly DiffRow[];
}

export function threadLines(
  thread: Pick<
    ReviewThread,
    "diffHunk" | "originalLine" | "originalStartLine" | "side" | "startSide"
  >,
): ThreadLines | undefined {
  const hunk = frozenHunk(thread.diffHunk);

  if (hunk === undefined) return undefined;
  const parsed = patchHunks(hunk)?.at(-1);

  if (parsed === undefined) return undefined;
  const { kept, own } = previewRows(parsed.rows, thread);

  return kept.length === 0 ? undefined : { header: parsed.header, rows: parsed.rows, kept, own };
}
