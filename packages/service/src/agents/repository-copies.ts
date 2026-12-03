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
 * lands, landed or failed with git's own last words, under its folder; a
 * run that ended marks itself done, and one whose process died is read as
 * dead; `copyProgress` reads all of it back. A run takes a lock with its
 * process's id in it, so a second start of the same run leaves the copying
 * to the first while it lives. The credential each clone needs stands at
 * the sandbox's firewall, never in the sandbox, as every clone's does
 * (`repository-shell.ts`).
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

/** How a run stands: still copying, ended with every repository's outcome written, or ended by its process dying first. */
export const COPY_STATE = { RUNNING: "running", DONE: "done", DEAD: "dead" } as const;

type CopyState = (typeof COPY_STATE)[keyof typeof COPY_STATE];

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

/** A run as it stands: the outcomes written so far, and whether it copies still, ended, or died. */
export interface CopyProgress {
  readonly outcomes: readonly CopyOutcome[];
  readonly state: CopyState;
}

const COPY_FILE = {
  MANIFEST: "manifest",
  OUTCOMES: "outcomes",
  LOCK: "lock",
  DONE: "done",
} as const;

/**
 * Note that a clone has no deadline, so a large repository lands however
 * long it takes, but one whose transfer stalls below a kilobyte a second
 * for ten minutes is ended by git itself, so no copy hangs on it.
 */
const COPY_ENVIRONMENT = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_HTTP_LOW_SPEED_LIMIT: "1000",
  GIT_HTTP_LOW_SPEED_TIME: "600",
  PAGER: "cat",
  GIT_PAGER: "cat",
} as const;

/** The variable the copy hands each clone's own script in, since `xargs` runs it afresh for each repository. */
const COPY_ONE_VARIABLE = "APP_COPY_ONE";

/** A tab, as the shell reads one in a script. */
const TAB = "$(printf '\\t')";

const NOT_MOVED = "the clone could not be moved into its folder";

/**
 * One repository's clone, run in /workspace with the run's folder as `$run`
 * and its manifest line, its index before it, as `$1`: cloned at the branch
 * beside its folder and moved in whole where the folder holds no repository
 * yet. An empty repository, whose origin holds no branch, is made afresh on
 * the branch unborn, as an agent's checkout is (`on_branch`). Its outcome is
 * written whole under its index: its folder, then `landed` or `failed`, then
 * git's last words.
 */
const COPY_ONE_SCRIPT = [
  "set -u",
  "umask 0002",
  CHECKOUT_BRANCH_FUNCTIONS,
  "outcome() {",
  `  printf '%s\\n%s\\n' "$folder" "$2" > "$run/${COPY_FILE.OUTCOMES}/$1.part"`,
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
  `if mv "$partial" "$folder"; then outcome "$index" ${COPY_OUTCOME.LANDED}; else echo "${NOT_MOVED}" > "$said"; outcome "$index" ${COPY_OUTCOME.FAILED} "$said"; fi`,
].join("\n");

/**
 * The copy, run in /workspace with the run's folder as `$1`: each line of
 * its manifest, a folder, a URL, and a branch apart by tabs, cloned by
 * `COPY_ONE_SCRIPT`, several at once; then the run marked done. A run takes
 * its lock with its process's id in it, so a start while another runs
 * leaves the copying to it, and one after a run whose process died takes
 * the run up again.
 */
const COPY_SCRIPT = [
  "set -u",
  'run="$1"',
  `lock="$run/${COPY_FILE.LOCK}"`,
  'if ! mkdir "$lock" 2>/dev/null; then',
  '  owner="$(cat "$lock/pid" 2>/dev/null)"',
  '  if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then exit 0; fi',
  '  rm -rf "$lock"',
  '  mkdir "$lock" 2>/dev/null || exit 0',
  "fi",
  'echo "$$" > "$lock/pid"',
  `mkdir -p "$run/${COPY_FILE.OUTCOMES}"`,
  "export run",
  "index=0",
  "while IFS= read -r line; do",
  `  printf '%s${"\\t"}%s\\0' "$index" "$line"`,
  "  index=$((index + 1))",
  `done < "$run/${COPY_FILE.MANIFEST}" | xargs -0 -n 1 -P ${REPOSITORY_COPY.PARALLEL} bash -c "$${COPY_ONE_VARIABLE}" copy-one`,
  `: > "$run/${COPY_FILE.DONE}"`,
].join("\n");

/**
 * Each outcome written so far, its file's words, one to a record ended by a
 * NUL; then how the run stands: `done` where it marked itself so, `dead`
 * where its process is gone without, and nothing while it copies.
 */
const PROGRESS_SCRIPT = [
  'run="$1"',
  `for file in "$run/${COPY_FILE.OUTCOMES}"/*; do`,
  '  case "$file" in *.part) continue ;; esac',
  '  [ -f "$file" ] || continue',
  '  cat "$file"',
  "  printf '\\0'",
  "done",
  `if [ -e "$run/${COPY_FILE.DONE}" ]; then printf '${COPY_STATE.DONE}'; exit 0; fi`,
  `owner="$(cat "$run/${COPY_FILE.LOCK}/pid" 2>/dev/null)"`,
  `if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; then printf '${COPY_STATE.DEAD}'; fi`,
].join("\n");

/** The folder a run keeps its state in. */
function runFolder(run: string): string {
  return `${REPOSITORY_COPY.RUNS}/${run}`;
}

/** A manifest of the copies, one line each, as `COPY_SCRIPT` reads it. */
function manifestOf(copies: readonly RepositoryCopy[]): string {
  return copies.map((copy) => `${copy.folder}\t${copy.url}\t${copy.branch}\n`).join("");
}

/** One record `PROGRESS_SCRIPT` printed: its folder, landed or failed with git's words; none where it holds no outcome. */
function outcomeOf(record: string): CopyOutcome | undefined {
  const [folder, kind, ...said] = record.split("\n");

  if (folder === undefined || folder === "") return undefined;

  if (kind === COPY_OUTCOME.LANDED) {
    return { folder, outcome: COPY_OUTCOME.LANDED, reason: undefined };
  }

  if (kind !== COPY_OUTCOME.FAILED) return undefined;
  const reason = said.join("\n").trim();

  return { folder, outcome: COPY_OUTCOME.FAILED, reason: reason || undefined };
}

/** The outcomes `PROGRESS_SCRIPT` printed, and how the run stands. */
function progressOf(printed: string): CopyProgress {
  const records = printed.split("\0");
  const last = records.at(-1);

  const state: CopyState =
    last === COPY_STATE.DONE || last === COPY_STATE.DEAD ? last : COPY_STATE.RUNNING;

  return {
    outcomes: records.flatMap((record) => {
      const outcome = outcomeOf(record);

      return outcome === undefined ? [] : [outcome];
    }),
    state,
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

/** A run of the copies as it stands in the sandbox: what landed or failed so far, each named by its folder, and whether it copies still, ended, or died. */
export const copyProgress = Effect.fn("web/copyProgress")(function* (
  api: SandboxService,
  target: SandboxTarget,
  run: string,
) {
  const read = yield* api.run(target, {
    command: "bash",
    args: ["-c", PROGRESS_SCRIPT, "progress", runFolder(run)],
  });

  return progressOf(read.stdout);
});
