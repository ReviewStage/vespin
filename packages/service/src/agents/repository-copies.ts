/**
 * repository-copies.ts -- repositories copied into a sandbox's /workspace by one detached command, each landing whole at its folder, its outcome written as it lands.
 *
 * A copy is a run of one bash script in the sandbox (`COPY_SCRIPT`), started
 * detached (`copiesStarted`) so no function waits on it: however long the
 * repositories take, the script runs on in the sandbox while it stands. It
 * clones several repositories at a time, each beside its folder and moved
 * in whole, so a folder holds a whole clone or none, and a folder that
 * already holds a repository is left as it stands, so a run started afresh
 * copies only what is missing. Each repository's outcome is written as it
 * lands, landed or failed with git's own last words, and a run that ended
 * marks itself done; `copyProgress` reads both back. A run takes a lock of
 * its own, so a second start of the same run leaves the copying to the
 * first. The credential each clone needs stands at the sandbox's firewall,
 * never in the sandbox, as every clone's does (`repository-shell.ts`).
 */

import { CHECKOUT_BRANCH_FUNCTIONS } from "@repo/features/checkout-branch";
import type { SandboxService, SandboxTarget } from "@repo/sandbox";
import { Effect } from "effect";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";

const REPOSITORY_COPY = {
  /** Where each run keeps its manifest, its outcomes, and its marks: outside the drive, so a fork never carries a run's state. */
  RUNS: "/tmp/vespin-copies",
  /** How many repositories one run clones at a time. */
  PARALLEL: 8,
  /** How much of git's words a failed clone keeps as its reason. */
  REASON_CHARS: 500,
} as const;

export const COPY_OUTCOME = { LANDED: "landed", FAILED: "failed" } as const;

type CopyOutcomeKind = (typeof COPY_OUTCOME)[keyof typeof COPY_OUTCOME];

/** One repository to copy: its folder under /workspace, lower-cased `owner/name`; the URL it is cloned from; and the branch it is cloned at. */
export interface RepositoryCopy {
  readonly folder: string;
  readonly url: string;
  readonly branch: string;
}

/** A repository's outcome: landed at its folder, or failed, with git's last words. */
export interface CopyOutcome {
  readonly folder: string;
  readonly outcome: CopyOutcomeKind;
  readonly reason: string | undefined;
}

/** A run as it stands: the outcomes written so far, and whether it ended. */
export interface CopyProgress {
  readonly outcomes: readonly CopyOutcome[];
  readonly done: boolean;
}

const COPY_FILE = {
  MANIFEST: "manifest",
  OUTCOMES: "outcomes",
  LOCK: "lock",
  DONE: "done",
} as const;

const COPY_ENVIRONMENT = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  PAGER: "cat",
  GIT_PAGER: "cat",
} as const;

/** The variable the copy hands each clone's own script in, since `xargs` runs it afresh for each repository. */
const COPY_ONE_VARIABLE = "APP_COPY_ONE";

/** A tab, as the shell reads one in a script. */
const TAB = "$(printf '\\t')";

/**
 * One repository's clone, run in /workspace with the run's folder as `$run`
 * and its manifest line, its index before it, as `$1`: cloned at the branch
 * beside its folder and moved in whole where the folder holds no repository
 * yet. An empty repository, whose origin holds no branch, is made afresh on
 * the branch unborn, as an agent's checkout is (`on_branch`). Its outcome is
 * written whole under its index, its first line `landed` or `failed` and
 * git's last words after it.
 */
const COPY_ONE_SCRIPT = [
  "set -u",
  "umask 0002",
  CHECKOUT_BRANCH_FUNCTIONS,
  "outcome() {",
  `  printf '%s\\n' "$2" > "$run/${COPY_FILE.OUTCOMES}/$1.part"`,
  `  if [ -n "\${3:-}" ]; then tail -c ${REPOSITORY_COPY.REASON_CHARS} "$3" >> "$run/${COPY_FILE.OUTCOMES}/$1.part"; fi`,
  `  mv "$run/${COPY_FILE.OUTCOMES}/$1.part" "$run/${COPY_FILE.OUTCOMES}/$1"`,
  "}",
  `IFS="${TAB}" read -r index folder url branch <<LINE`,
  "$1",
  "LINE",
  `if [ -d "$folder/.git" ]; then outcome "$index" ${COPY_OUTCOME.LANDED}; exit 0; fi`,
  'said="$run/said.$index"',
  'partial="$folder.copying"',
  'mkdir -p "$(dirname "$folder")"',
  'rm -rf "$partial"',
  'if ! git clone --quiet -c core.sharedRepository=group --single-branch --branch "$branch" "$url" "$partial" 2> "$said"; then',
  '  rm -rf "$partial"',
  '  if ! { git init --quiet --shared=group "$partial" && git -C "$partial" remote add origin "$url" && (cd "$partial" && on_branch "$branch"); } 2>> "$said"; then',
  '    rm -rf "$partial"',
  `    outcome "$index" ${COPY_OUTCOME.FAILED} "$said"`,
  "    exit 0",
  "  fi",
  "fi",
  'rm -rf "$folder"',
  'mv "$partial" "$folder"',
  `outcome "$index" ${COPY_OUTCOME.LANDED}`,
].join("\n");

/**
 * The copy, run in /workspace with the run's folder as `$1`: each line of
 * its manifest, a folder, a URL, and a branch apart by tabs, cloned by
 * `COPY_ONE_SCRIPT`, several at once; then the run marked done. A run whose
 * lock another start holds leaves the copying to it.
 */
const COPY_SCRIPT = [
  "set -u",
  'run="$1"',
  `mkdir "$run/${COPY_FILE.LOCK}" 2>/dev/null || exit 0`,
  `mkdir -p "$run/${COPY_FILE.OUTCOMES}"`,
  "export run",
  "index=0",
  "while IFS= read -r line; do",
  `  printf '%s${"\\t"}%s\\0' "$index" "$line"`,
  "  index=$((index + 1))",
  `done < "$run/${COPY_FILE.MANIFEST}" | xargs -0 -n 1 -P ${REPOSITORY_COPY.PARALLEL} bash -c "$${COPY_ONE_VARIABLE}" copy-one`,
  `: > "$run/${COPY_FILE.DONE}"`,
].join("\n");

/** Each outcome written so far, its index, a tab, and its file's words, one to a record ended by a NUL; then `done` where the run ended. */
const PROGRESS_SCRIPT = [
  'run="$1"',
  `for file in "$run/${COPY_FILE.OUTCOMES}"/*; do`,
  '  case "$file" in *.part) continue ;; esac',
  '  [ -f "$file" ] || continue',
  `  printf '%s${"\\t"}' "$(basename "$file")"`,
  '  cat "$file"',
  "  printf '\\0'",
  "done",
  `if [ -e "$run/${COPY_FILE.DONE}" ]; then printf '${COPY_FILE.DONE}'; fi`,
].join("\n");

/** The folder a run keeps its state in. */
function runFolder(run: string): string {
  return `${REPOSITORY_COPY.RUNS}/${run}`;
}

/** A manifest of the copies, one line each, as `COPY_SCRIPT` reads it. */
function manifestOf(copies: readonly RepositoryCopy[]): string {
  return copies.map((copy) => `${copy.folder}\t${copy.url}\t${copy.branch}\n`).join("");
}

/** One record `PROGRESS_SCRIPT` printed, named by its copy's folder; none where it names no copy or no outcome. */
function outcomeOf(record: string, copies: readonly RepositoryCopy[]): CopyOutcome | undefined {
  const tab = record.indexOf("\t");

  if (tab < 0) return undefined;
  const copy = copies[Number(record.slice(0, tab))];
  const [kind, ...said] = record.slice(tab + 1).split("\n");

  if (copy === undefined) return undefined;

  if (kind === COPY_OUTCOME.LANDED) {
    return { folder: copy.folder, outcome: COPY_OUTCOME.LANDED, reason: undefined };
  }

  if (kind !== COPY_OUTCOME.FAILED) return undefined;
  const reason = said.join("\n").trim();

  return { folder: copy.folder, outcome: COPY_OUTCOME.FAILED, reason: reason || undefined };
}

/** The outcomes `PROGRESS_SCRIPT` printed, each named by its copy's folder, and whether the run ended. */
function progressOf(printed: string, copies: readonly RepositoryCopy[]): CopyProgress {
  const records = printed.split("\0");

  return {
    outcomes: records.flatMap((record) => {
      const outcome = outcomeOf(record, copies);

      return outcome === undefined ? [] : [outcome];
    }),
    done: records.at(-1) === COPY_FILE.DONE,
  };
}

/**
 * A run of the copies started detached in the sandbox, its manifest written
 * under the run's folder first; answers the command's id. Note that a run
 * started again under the same name while the first runs copies nothing:
 * it takes no lock and ends at once.
 */
export const copiesStarted = Effect.fn("web/copiesStarted")(function* (
  api: SandboxService,
  target: SandboxTarget,
  run: string,
  copies: readonly RepositoryCopy[],
) {
  const folder = runFolder(run);

  yield* api.writeFiles(target, [
    {
      path: `${folder}/${COPY_FILE.MANIFEST}`,
      contents: new TextEncoder().encode(manifestOf(copies)),
      mode: 0o644,
    },
  ]);

  return yield* api.start(target, {
    command: "bash",
    args: ["-c", COPY_SCRIPT, "copy", folder],
    cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
    env: { ...COPY_ENVIRONMENT, [COPY_ONE_VARIABLE]: COPY_ONE_SCRIPT },
    sudo: false,
  });
});

/** A run of the copies as it stands in the sandbox: what landed or failed so far, and whether it ended. */
export const copyProgress = Effect.fn("web/copyProgress")(function* (
  api: SandboxService,
  target: SandboxTarget,
  run: string,
  copies: readonly RepositoryCopy[],
) {
  const read = yield* api.run(target, {
    command: "bash",
    args: ["-c", PROGRESS_SCRIPT, "progress", runFolder(run)],
  });

  return progressOf(read.stdout, copies);
});
