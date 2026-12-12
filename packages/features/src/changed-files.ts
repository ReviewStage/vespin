import { sha256Hex } from "@repo/wire";
import {
  type AgentChangedFile,
  CHANGED_FILE_STATUS,
  type ChangedFileStatus,
  PATCH_OMITTED,
} from "./agent-wire.js";
import { LOCKFILE_NAMES } from "./diff-hunks.js";
import { countWords, TERM } from "./words.js";

const LARGE_FILE_LINES = 1000;

export const CHANGES_WORDS = {
  READING: "Loading changes",
  FAILED: "The changes could not be read.",
  NO_PULL_REQUEST: "No pull request yet.",
  EMPTY: "This pull request changes no files.",
  TRUNCATED: "Only the first files are shown; this pull request has more.",
  OMITTED: {
    [PATCH_OMITTED.BINARY]: "Binary file not shown.",
    [PATCH_OMITTED.TOO_LARGE]: "This file's diff is too large to show.",
    [PATCH_OMITTED.SECRET]: "This file is kept secret.",
  },
  UNCHANGED_CONTENTS: "File renamed without changes to its contents.",
  NO_HUNKS: "No changes to show in this file.",
  UNREADABLE: "This file's diff could not be read.",
  TOO_NARROW_TO_SPLIT: "Needs a wider panel",
  UNPLACED_THREADS: "Comments on lines this diff does not show",
} as const;

export const TURN_CHANGES_WORDS = {
  READING: "Loading the turn's changes",
  FAILED: "The turn's changes could not be read.",
  GONE: "These changes are no longer available.",
  GONE_WHY: "The checkout the turn started from is gone from the agent's machine.",
  EMPTY: "This turn changed no files.",
  TRUNCATED: "This turn's changes are too large to show whole; some files or lines are left out.",
} as const;

export const STATUS_LETTER = {
  [CHANGED_FILE_STATUS.ADDED]: "A",
  [CHANGED_FILE_STATUS.MODIFIED]: "M",
  [CHANGED_FILE_STATUS.DELETED]: "D",
  [CHANGED_FILE_STATUS.RENAMED]: "R",
} as const;

export const STATUS_WORDS = {
  [CHANGED_FILE_STATUS.ADDED]: "Added",
  [CHANGED_FILE_STATUS.MODIFIED]: "Modified",
  [CHANGED_FILE_STATUS.DELETED]: "Deleted",
  [CHANGED_FILE_STATUS.RENAMED]: "Renamed",
} as const satisfies Record<ChangedFileStatus, string>;

export function filesWords(files: number): string {
  return countWords(files, TERM.FILE);
}

const MINUS = "−";

export const CHANGES_COUNT = { ADDED: "added", REMOVED: "removed" } as const;

export type ChangesCount = (typeof CHANGES_COUNT)[keyof typeof CHANGES_COUNT];

export type ChangesRun = { readonly words: string; readonly count?: ChangesCount | undefined };

export type ChangesTally = {
  readonly files: number;
  readonly additions: number;
  readonly deletions: number;
};

export function changesTally(
  files: readonly { readonly additions: number; readonly deletions: number }[],
): ChangesTally {
  return {
    files: files.length,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
  };
}

export function changesRuns(changed: ChangesTally): readonly ChangesRun[] {
  return [
    { words: `${filesWords(changed.files)} · ` },
    { words: `+${changed.additions}`, count: CHANGES_COUNT.ADDED },
    { words: " " },
    { words: `${MINUS}${changed.deletions}`, count: CHANGES_COUNT.REMOVED },
  ];
}

export function turnFilesRuns(changed: ChangesTally): readonly ChangesRun[] {
  return [
    { words: filesWords(changed.files) },
    ...(changed.additions > 0
      ? [{ words: ` +${changed.additions}`, count: CHANGES_COUNT.ADDED }]
      : []),
    ...(changed.deletions > 0
      ? [{ words: ` ${MINUS}${changed.deletions}`, count: CHANGES_COUNT.REMOVED }]
      : []),
  ];
}

export function changesLine(changed: ChangesTally): string {
  return changesRuns(changed)
    .map((run) => run.words)
    .join("");
}

export function fileNotice(file: AgentChangedFile): string | undefined {
  if (file.omitted !== null) return CHANGES_WORDS.OMITTED[file.omitted];

  if (file.patch === null) return CHANGES_WORDS.OMITTED[PATCH_OMITTED.TOO_LARGE];

  if (file.patch.trim() !== "") return undefined;

  return file.status === CHANGED_FILE_STATUS.RENAMED
    ? CHANGES_WORDS.UNCHANGED_CONTENTS
    : CHANGES_WORDS.NO_HUNKS;
}

export function filterFiles(
  files: readonly AgentChangedFile[],
  query: string,
): readonly AgentChangedFile[] {
  const asked = query.trim().toLowerCase();

  if (asked === "") return files;

  return files.filter((file) => file.path.toLowerCase().includes(asked));
}

function compareStep(a: string, aFolder: boolean, b: string, bFolder: boolean): number {
  if (aFolder !== bFolder) return aFolder ? -1 : 1;
  const aDot = a.startsWith(".");

  if (aDot !== b.startsWith(".")) return aDot ? -1 : 1;

  return a.toLowerCase().localeCompare(b.toLowerCase());
}

function compareTreePaths(a: string, b: string): number {
  const aSteps = a.split("/");
  const bSteps = b.split("/");

  for (let at = 0; at < Math.min(aSteps.length, bSteps.length); at += 1) {
    const aStep = aSteps[at] ?? "";
    const bStep = bSteps[at] ?? "";

    if (aStep === bStep) continue;

    return compareStep(aStep, at < aSteps.length - 1, bStep, at < bSteps.length - 1);
  }

  return aSteps.length - bSteps.length;
}

export function treeOrder(files: readonly AgentChangedFile[]): readonly AgentChangedFile[] {
  return files.toSorted((a, b) => compareTreePaths(a.path, b.path));
}

export function startsCollapsed(file: AgentChangedFile): boolean {
  if (fileNotice(file) !== undefined) return false;

  return (
    file.status === CHANGED_FILE_STATUS.DELETED ||
    file.additions + file.deletions > LARGE_FILE_LINES ||
    LOCKFILE_NAMES.has(file.path.split("/").at(-1) ?? "")
  );
}

export function folderAndName(path: string): { readonly folder: string; readonly name: string } {
  const slash = path.lastIndexOf("/");

  return slash === -1
    ? { folder: "", name: path }
    : { folder: path.slice(0, slash), name: path.slice(slash + 1) };
}

export function gitHubFileDiffLink(pullRequestUrl: string, path: string): string {
  return `${pullRequestUrl.replace(/\/$/u, "")}/files#diff-${sha256Hex(new TextEncoder().encode(path))}`;
}
