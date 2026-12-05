import { DIFF_SIDE, type DiffSide, type ReviewThread } from "@repo/features/agent-wire";
import { DIFF_ROW, type DiffRowKind, patchHunks } from "@repo/features/diff-hunks";
import { countWords, TERM } from "@repo/features/words";

const DRAWN_ROW = {
  HUNK: "h",
  CONTEXT: "c",
  ADDED: "a",
  REMOVED: "r",
  NOTE: "n",
  THREAD: "t",
} as const;

type DrawnRow = (typeof DRAWN_ROW)[keyof typeof DRAWN_ROW];

const ROW_LETTER = {
  [DIFF_ROW.CONTEXT]: DRAWN_ROW.CONTEXT,
  [DIFF_ROW.ADDED]: DRAWN_ROW.ADDED,
  [DIFF_ROW.REMOVED]: DRAWN_ROW.REMOVED,
  [DIFF_ROW.NOTE]: DRAWN_ROW.NOTE,
} as const satisfies Record<DiffRowKind, DrawnRow>;

const NO_LINE = 0;

const THREAD_PARTS = "\u001f";

const UNPLACED_WORDS = "On a line this diff doesn't show";

function withoutReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

export interface DiffColumns {
  readonly kinds: string;
  readonly oldLines: readonly number[];
  readonly newLines: readonly number[];
  readonly text: string;
}

export interface DrawnDiff {
  readonly columns: DiffColumns;
  readonly threads: ReadonlyMap<number, ReviewThread>;
}

function threadWords(thread: ReviewThread, placed: boolean): string {
  const first = thread.comments[0];
  const words = first?.markdown ?? first?.body ?? "";
  const opening = words.split("\n").find((line) => line.trim() !== "") ?? "";
  const replies = thread.comments.length - 1 + thread.more;

  const marks = [
    placed ? undefined : UNPLACED_WORDS,
    replies === 0 ? undefined : countWords(replies, TERM.REPLY),
    thread.resolved ? "Resolved" : undefined,
    thread.outdated ? "Outdated" : undefined,
  ].filter((mark) => mark !== undefined);

  return `${first?.by.login ?? ""} · ${opening}${THREAD_PARTS}${marks.join(" · ")}`;
}

export function drawnDiff(
  patch: string,
  threads: readonly ReviewThread[],
  path?: string | undefined,
): DrawnDiff | undefined {
  const hunks = patchHunks(patch);

  if (hunks === undefined) return undefined;

  const kinds: string[] = [];
  const oldLines: number[] = [];
  const newLines: number[] = [];
  const lines: string[] = [];
  const placedThreads = new Map<number, ReviewThread>();
  const own = threads.filter((thread) => thread.path === path && thread.comments.length > 0);

  const onOld = new Map<number, ReviewThread[]>();
  const onNew = new Map<number, ReviewThread[]>();
  const shown = new Set<ReviewThread>();

  for (const thread of own) {
    if (thread.line === null || thread.outdated) continue;
    const bySide = thread.side === DIFF_SIDE.LEFT ? onOld : onNew;
    bySide.set(thread.line, [...(bySide.get(thread.line) ?? []), thread]);
  }

  for (const hunk of hunks) {
    for (const row of hunk.rows) {
      for (const thread of [
        ...(row.oldLine === undefined ? [] : (onOld.get(row.oldLine) ?? [])),
        ...(row.newLine === undefined ? [] : (onNew.get(row.newLine) ?? [])),
      ]) {
        shown.add(thread);
      }
    }
  }

  const pushThread = (thread: ReviewThread) => {
    placedThreads.set(kinds.length, thread);
    kinds.push(DRAWN_ROW.THREAD);
    oldLines.push(NO_LINE);
    newLines.push(NO_LINE);
    lines.push(threadWords(thread, shown.has(thread)));
  };

  for (const thread of own) if (!shown.has(thread)) pushThread(thread);

  for (const hunk of hunks) {
    kinds.push(DRAWN_ROW.HUNK);
    oldLines.push(NO_LINE);
    newLines.push(NO_LINE);
    lines.push(withoutReturn(hunk.header));

    for (const row of hunk.rows) {
      kinds.push(ROW_LETTER[row.kind]);
      oldLines.push(row.oldLine ?? NO_LINE);
      newLines.push(row.newLine ?? NO_LINE);
      lines.push(withoutReturn(row.text));

      const under = [
        ...(row.kind === DIFF_ROW.ADDED || row.oldLine === undefined
          ? []
          : (onOld.get(row.oldLine) ?? [])),
        ...(row.kind === DIFF_ROW.REMOVED || row.newLine === undefined
          ? []
          : (onNew.get(row.newLine) ?? [])),
      ];

      for (const thread of under) pushThread(thread);
    }
  }

  return {
    columns: { kinds: kinds.join(""), oldLines, newLines, text: lines.join("\n") },
    threads: placedThreads,
  };
}

export function diffLineText(patch: string, line: number, side: DiffSide): string | undefined {
  for (const hunk of patchHunks(patch) ?? []) {
    for (const row of hunk.rows) {
      const at = side === DIFF_SIDE.LEFT ? row.oldLine : row.newLine;

      if (
        at === line &&
        (side === DIFF_SIDE.LEFT ? row.kind !== DIFF_ROW.ADDED : row.kind !== DIFF_ROW.REMOVED)
      ) {
        return withoutReturn(row.text);
      }
    }
  }

  return undefined;
}
