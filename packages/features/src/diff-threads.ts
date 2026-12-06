import { DIFF_SIDE, type DiffSide, type ReviewThread } from "./agent-wire.js";
import { type DiffHunk, patchHunks } from "./diff-hunks.js";

export type DrawnLines = Readonly<Record<DiffSide, ReadonlySet<number>>>;

export interface ThreadOnLine {
  readonly thread: ReviewThread;
  readonly key: string;
  readonly line: number;
}

export interface PathThreads {
  readonly placed: readonly ThreadOnLine[];
  readonly above: readonly ThreadOnLine[];
}

export type LinedThread = ReviewThread & { readonly line: number };

export function openable(thread: ReviewThread): thread is LinedThread {
  return thread.line !== null && !thread.outdated;
}

export function hunkLines(hunks: readonly DiffHunk[]): DrawnLines {
  const rows = hunks.flatMap((hunk) => hunk.rows);

  return {
    [DIFF_SIDE.LEFT]: new Set(
      rows.flatMap((row) => (row.oldLine === undefined ? [] : [row.oldLine])),
    ),
    [DIFF_SIDE.RIGHT]: new Set(
      rows.flatMap((row) => (row.newLine === undefined ? [] : [row.newLine])),
    ),
  };
}

export function patchLines(patch: string | null): DrawnLines {
  return hunkLines(patch === null ? [] : (patchHunks(patch) ?? []));
}

export function threadsOnPath(
  threads: readonly ReviewThread[],
  path: string,
  lines: DrawnLines,
  alsoPlaced: (thread: ReviewThread) => boolean = () => false,
): PathThreads {
  const placed: ThreadOnLine[] = [];
  const above: ThreadOnLine[] = [];

  for (const thread of threads) {
    const key = thread.comments[0]?.url;

    if (thread.path !== path || key === undefined) continue;
    const line = thread.line;

    if (line !== null && (lines[thread.side].has(line) || alsoPlaced(thread))) {
      placed.push({ thread, key, line });
    } else above.push({ thread, key, line: line ?? thread.originalLine ?? 0 });
  }

  return { placed, above };
}
