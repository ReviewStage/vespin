import type { AgentChangedFile, ReviewThread } from "@repo/features/agent-wire";
import { patchHunks } from "@repo/features/diff-hunks";
import type { ModelProvider } from "@repo/features/models-wire";
import {
  type Chapter,
  type ChapterHunk,
  chapterPatches,
  LINE_REF_SIDE,
  type LineRef,
  threadInChapter,
} from "@repo/features/pull-request-chapters";
import type { ChaptersRunsOn } from "@repo/features/pull-request-chapters-wire";
import type { DiffLineSpan } from "../diff-view/contract.js";

export function pickedRunsOn(
  runsOn: ChaptersRunsOn | undefined,
  choices: readonly ChaptersRunsOn[] | undefined,
  picked: ModelProvider | undefined,
): ChaptersRunsOn | undefined {
  return choices?.find((choice) => choice.provider === picked) ?? runsOn;
}

export function chapterPaths(
  chapter: Chapter,
  files: readonly AgentChangedFile[],
): readonly string[] {
  return chapterPatches(chapter, files).map((file) => file.path);
}

export function chapterViewed(
  paths: readonly string[],
  viewed: (path: string) => boolean,
): boolean {
  return paths.length > 0 && paths.every(viewed);
}

export function chapterMarks(
  paths: readonly string[],
  viewed: (path: string) => boolean,
): readonly string[] {
  return chapterViewed(paths, viewed) ? paths : paths.filter((path) => !viewed(path));
}

export function chapterThreadCount(
  chapter: Chapter,
  threads: readonly ReviewThread[],
  hunks: readonly ChapterHunk[],
): number {
  return threads.filter((thread) => threadInChapter(thread, chapter, hunks)).length;
}

export function lineRefLines(ref: LineRef): string {
  return ref.startLine === ref.endLine ? `L${ref.startLine}` : `L${ref.startLine}–${ref.endLine}`;
}

export function lineRefLabel(ref: LineRef): string {
  return `${ref.path} · ${lineRefLines(ref)}`;
}

const SIDE_RANK = { [LINE_REF_SIDE.DELETIONS]: 0, [LINE_REF_SIDE.ADDITIONS]: 1 } as const;

export function firstLineRef(
  refs: readonly LineRef[],
  paths: readonly string[],
): LineRef | undefined {
  const rank = (ref: LineRef) => {
    const at = paths.indexOf(ref.path);

    return at === -1 ? paths.length : at;
  };

  const sorted = [...refs].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);

    if (a.path !== b.path) return 0;

    if (a.startLine !== b.startLine) return a.startLine - b.startLine;

    if (a.side !== b.side) return SIDE_RANK[a.side] - SIDE_RANK[b.side];

    return a.endLine - b.endLine;
  });

  return sorted[0];
}

export function drawnLines(
  file: AgentChangedFile | undefined,
  ref: LineRef,
): DiffLineSpan | undefined {
  if (file === undefined || file.path !== ref.path) return undefined;

  if (file.omitted !== null || file.patch === null) return undefined;
  const additions = ref.side === LINE_REF_SIDE.ADDITIONS;

  for (const hunk of patchHunks(file.patch) ?? []) {
    const first = additions ? hunk.newStart : hunk.oldStart;
    const last = first + (additions ? hunk.newLines : hunk.oldLines) - 1;

    if (ref.startLine < first || ref.startLine > last) continue;

    return { side: ref.side, startLine: ref.startLine, endLine: Math.min(ref.endLine, last) };
  }

  return undefined;
}

export function steppedChapter(at: number, step: number, count: number): number {
  return Math.min(Math.max(0, count - 1), Math.max(0, at + step));
}
