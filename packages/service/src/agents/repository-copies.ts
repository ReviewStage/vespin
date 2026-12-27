import { basename } from "node:path";
import { AGENT_USER } from "@repo/agent-runner/pins";
import { CHECKOUT_BRANCH_EXIT, CHECKOUT_BRANCH_FUNCTIONS } from "@repo/features/checkout-branch";
import {
  type CommandAsk,
  SANDBOX_TEMP,
  type SandboxService,
  type SandboxTarget,
  SandboxUnavailable,
  scrubbedOutput,
} from "@repo/sandbox";
import { Duration, Effect, Redacted } from "effect";
import {
  type CredentialFolder,
  credentialStagingFolder,
  folderReadied,
  memoryPathsOf,
  type ReadiedFolder,
  ranWithCredentialFolder,
  withCredentialFolder,
} from "./credential-folder.js";
import { cloneConfigFile, includedConfigEnv, type SandboxCredential } from "./github-credential.js";
import { inWorkspace, REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { LANDED_INTO_FUNCTION } from "./repository-shell.js";
import { LINK_SANDBOX_STATE_FOLDER, SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";
import { SERVICE_TEMP } from "./sandbox-temp-names.js";

const REPOSITORY_COPY = {
  RUNS: `${SANDBOX_TEMP.FOLDER}/${SERVICE_TEMP.COPIES}`,
  STAGED: `${SANDBOX_TEMP.FOLDER}/${SERVICE_TEMP.COPIES_STAGED}`,
  PARALLEL: 8,
  REASON_CHARS: 500,
} as const;

export const COPY_OUTCOME = { LANDED: "landed", FAILED: "failed" } as const;

type CopyOutcomeKind = (typeof COPY_OUTCOME)[keyof typeof COPY_OUTCOME];

export const COPY_HELD = { KEEP: "keep", REFRESH: "refresh" } as const;

type CopyHeld = (typeof COPY_HELD)[keyof typeof COPY_HELD];

export const COPY_STATE = { RUNNING: "running", DONE: "done", DEAD: "dead" } as const;

type CopyState = (typeof COPY_STATE)[keyof typeof COPY_STATE];

interface CheckoutCopy {
  readonly into: string;
  readonly recordedAs: string;
  readonly fallback: string;
}

export interface RepositoryCopy {
  readonly folder: string;
  readonly url: string;
  readonly branch: string;
  readonly checkout?: CheckoutCopy | undefined;
}

export interface CopyOutcome {
  readonly folder: string;
  readonly outcome: CopyOutcomeKind;
  readonly reason: string | undefined;
}

export interface CopyProgress {
  readonly outcomes: readonly CopyOutcome[];
  readonly state: CopyState;
  readonly copyingKib: number;
}

export interface CopyPace {
  readonly outcomes: number;
  readonly copyingKib: number;
  readonly movedAt: number;
}

const COPY_FILE = {
  OUTCOMES: "outcomes",
  LOCK: "lock",
  DONE: "done",
  CREDENTIALS: "credentials.gitconfig",
  MANIFEST: "manifest",
} as const;

const COPY_FILE_MODE = {
  CREDENTIALS: 0o600,
  MANIFEST: 0o644,
} as const;

interface PlacedFile {
  readonly name: string;
  readonly contents: Uint8Array;
  readonly mode: number;
}

const COPY_ENVIRONMENT = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_HTTP_LOW_SPEED_LIMIT: "1000",
  GIT_HTTP_LOW_SPEED_TIME: "600",
  PAGER: "cat",
  GIT_PAGER: "cat",
} as const;

const COPY_STALL = {
  AFTER: Duration.sum(
    Duration.seconds(Number(COPY_ENVIRONMENT.GIT_HTTP_LOW_SPEED_TIME)),
    Duration.minutes(5),
  ),
} as const;

const COPYING_KIB = "copying-kib ";

const TAB = "$(printf '\\t')";

const NOT_MOVED = "the clone could not be moved into its folder";

const { PATH: SANDBOX_PATH } = REPOSITORY_SANDBOX_CONTRACT;

const CHECKOUT_COPY_LINES = [
  'if [ -n "$into" ]; then',
  "  checkout_failed() {",
  `    outcome "$index" ${COPY_OUTCOME.FAILED} "$said"`,
  `    mark="${SANDBOX_PATH.COPIES_FAILED}/$into"`,
  `    if [ "$into" = ${inWorkspace(SANDBOX_PATH.CHECKOUT)} ]; then mark=${SANDBOX_PATH.CHECKOUT_FAILED}; fi`,
  '    mkdir -p "$(dirname "$mark")" && cp "$said" "$mark"',
  "    exit 0",
  "  }",
  "  checkout_linked() {",
  '    mkdir -p "$(dirname "$folder")"',
  '    if [ ! -e "$folder" ] && [ ! -L "$folder" ]; then ln -s "$PWD/$into" "$folder"; fi',
  `    outcome "$index" ${COPY_OUTCOME.LANDED}`,
  "    exit 0",
  "  }",
  '  if [ -e "$into/.git" ]; then checkout_linked; fi',
  '  partial="$folder.copying"',
  '  mkdir -p "$(dirname "$folder")"',
  '  set -- "$branch"',
  '  if [ "$fallback" != "$branch" ]; then set -- "$branch" "$fallback"; fi',
  "  status=1",
  '  for want in "$@"; do',
  '    rm -rf "$partial"',
  '    if git clone --quiet -c core.sharedRepository=group --no-checkout --single-branch --branch "$want" "$url" "$partial" 2>> "$said"; then status=0; break; fi',
  '    rm -rf "$partial"',
  "    status=0",
  '    { git init --quiet --shared=group "$partial" && git -C "$partial" remote add origin "$url" && (cd "$partial" && on_branch "$want"); } 2>> "$said" || status=$?',
  `    if [ "$status" -ne ${CHECKOUT_BRANCH_EXIT.MISSING} ]; then break; fi`,
  "  done",
  '  if [ "$status" -ne 0 ]; then rm -rf "$partial"; checkout_failed; fi',
  `  ${LINK_SANDBOX_STATE_FOLDER}`,
  `  mkdir -p ${SANDBOX_STATE_FOLDER} && printf '%s' "$recorded" > ${SANDBOX_PATH.CHECKOUT_RECORD}`,
  '  if ! landed_into "$partial" "$into" 2>> "$said"; then rm -rf "$partial"; checkout_failed; fi',
  '  rm -rf "$partial"',
  '  git -C "$into" symbolic-ref refs/remotes/origin/HEAD "refs/remotes/origin/$want" 2>/dev/null',
  "  checkout_linked",
  "fi",
];

const COPY_ONE_SCRIPT = [
  "set -u",
  "umask 0002",
  CHECKOUT_BRANCH_FUNCTIONS,
  LANDED_INTO_FUNCTION,
  "outcome() {",
  `  printf '%s\\n%s\\n' "$folder" "$2" > "$run/${COPY_FILE.OUTCOMES}/$1.part"`,
  `  if [ -n "\${3:-}" ]; then tail -c ${REPOSITORY_COPY.REASON_CHARS} "$3" >> "$run/${COPY_FILE.OUTCOMES}/$1.part"; fi`,
  `  mv "$run/${COPY_FILE.OUTCOMES}/$1.part" "$run/${COPY_FILE.OUTCOMES}/$1"`,
  "}",
  "copy_failed() {",
  `  outcome "$index" ${COPY_OUTCOME.FAILED} "$said"`,
  `  mkdir -p "$(dirname "${SANDBOX_PATH.COPIES_FAILED}/$folder")" && cp "$said" "${SANDBOX_PATH.COPIES_FAILED}/$folder"`,
  "}",
  "from_seed() {",
  `  [ -d "${SANDBOX_PATH.SEED}/$folder/.git" ] && cp -a "${SANDBOX_PATH.SEED}/$folder" "$partial" && (cd "$partial" && git remote set-url origin "$url" && on_branch "$branch")`,
  "}",
  `IFS="${TAB}" read -r index folder url branch into recorded fallback <<LINE`,
  "$1",
  "LINE",
  'said="$run/said.$index"',
  ...CHECKOUT_COPY_LINES,
  'if [ -d "$folder/.git" ]; then',
  `  if [ "$held" != "${COPY_HELD.REFRESH}" ]; then outcome "$index" ${COPY_OUTCOME.LANDED}; exit 0; fi`,
  `  if (cd "$folder" && git remote set-url origin "$url" && on_branch "$branch") 2> "$said"; then outcome "$index" ${COPY_OUTCOME.LANDED}; else outcome "$index" ${COPY_OUTCOME.FAILED} "$said"; fi`,
  "  exit 0",
  "fi",
  'partial="$folder.copying"',
  'mkdir -p "$(dirname "$folder")"',
  'rm -rf "$partial"',
  'if ! from_seed 2> "$said"; then',
  '  rm -rf "$partial"',
  '  if ! git clone --quiet -c core.sharedRepository=group --single-branch --branch "$branch" "$url" "$partial" 2> "$said"; then',
  '    rm -rf "$partial"',
  '    if ! { git init --quiet --shared=group "$partial" && git -C "$partial" remote add origin "$url" && (cd "$partial" && on_branch "$branch"); } 2>> "$said"; then',
  '      rm -rf "$partial"',
  "      copy_failed",
  "      exit 0",
  "    fi",
  "  fi",
  "fi",
  'rm -rf "$folder"',
  `if mv "$partial" "$folder"; then outcome "$index" ${COPY_OUTCOME.LANDED}; else echo "${NOT_MOVED}" > "$said"; copy_failed; fi`,
].join("\n");

const COPY_SCRIPT = [
  "set -uo pipefail",
  "umask 0022",
  'run="$1"',
  'copy_one="$2"',
  'held="$3"',
  'mkdir -p "$run"',
  `lock="$run/${COPY_FILE.LOCK}"`,
  'if ! mkdir "$lock" 2>/dev/null; then',
  '  owner="$(cat "$lock/pid" 2>/dev/null)"',
  '  if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then exit 0; fi',
  '  rm -rf "$lock"',
  '  mkdir "$lock" 2>/dev/null || exit 0',
  "fi",
  'echo "$$" > "$lock/pid"',
  `mkdir -p "$run/${COPY_FILE.OUTCOMES}"`,
  "export run held",
  "index=0",
  "while IFS= read -r line; do",
  `  printf '%s${"\\t"}%s\\0' "$index" "$line"`,
  "  index=$((index + 1))",
  `done < "$run/${COPY_FILE.MANIFEST}" | xargs -0 -r -n 1 -P ${REPOSITORY_COPY.PARALLEL} bash -c "$copy_one" copy-one || exit`,
  `: > "$run/${COPY_FILE.DONE}"`,
].join("\n");

const PLACED_SCRIPT = [
  "set -eu",
  'runs="$1"',
  'staged="$2"',
  'run="$3"',
  "shift 3",
  "left=()",
  'for ((at = 1; at <= $#; at += 3)); do left+=("$staged/${!at}"); done',
  'trap \'rm -f -- "${left[@]}"; rmdir -- "$staged" 2>/dev/null || true\' EXIT',
  `install -d -o ${AGENT_USER} -m 0755 "$runs" "$run"`,
  'while [ "$#" -ge 3 ]; do',
  '  chmod "$2" "$staged/$1"',
  `  chown ${AGENT_USER} "$staged/$1"`,
  `  install -d -o ${AGENT_USER} -m 0755 "$3"`,
  '  mv -f -- "$staged/$1" "$3/$1"',
  "  shift 3",
  "done",
].join("\n");

const CREDENTIALS_CLEARED_SCRIPT = [
  "set -eu",
  'runs="$1"',
  'staged="$2"',
  'run="$3"',
  'credentials="$4"',
  `install -d -o ${AGENT_USER} -m 0755 "$runs" "$run"`,
  `rm -f -- "$run/${COPY_FILE.CREDENTIALS}" "$credentials/${COPY_FILE.CREDENTIALS}" "$staged/${COPY_FILE.CREDENTIALS}"`,
].join("\n");

const STAGED_CLEARED_SCRIPT = 'rm -f -- "$@" 2>/dev/null || sudo -n rm -f -- "$@"';

const PROGRESS_SCRIPT = [
  'run="$1"',
  'root="$2"',
  `finished=""; [ -e "$run/${COPY_FILE.DONE}" ] && finished=1`,
  `owner="$(cat "$run/${COPY_FILE.LOCK}/pid" 2>/dev/null)"`,
  'gone=""; [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null && [ ! -d "/proc/$owner" ] && gone=1',
  "kib=0",
  `while IFS="${TAB}" read -r folder rest; do`,
  '  partial="$root/$folder.copying"',
  '  [ -d "$partial" ] || continue',
  '  size="$(du -sk -- "$partial" 2>/dev/null | cut -f1)"',
  '  [ -n "$size" ] && kib=$((kib + size))',
  `done < "$run/${COPY_FILE.MANIFEST}"`,
  `printf '${COPYING_KIB}%s\\0' "$kib"`,
  `for file in "$run/${COPY_FILE.OUTCOMES}"/*; do`,
  '  case "$file" in *.part) continue ;; esac',
  '  [ -f "$file" ] || continue',
  '  cat "$file"',
  "  printf '\\0'",
  "done",
  `if [ -n "$finished" ]; then printf '${COPY_STATE.DONE}'; exit 0; fi`,
  `if [ -n "$gone" ] && [ ! -e "$run/${COPY_FILE.DONE}" ]; then printf '${COPY_STATE.DEAD}'; fi`,
].join("\n");

const COPIES_IN_MEMORY = [REPOSITORY_COPY.RUNS, REPOSITORY_COPY.STAGED].flatMap((folder) =>
  memoryPathsOf(basename(folder)),
);

const CLEARED_SCRIPT = [
  `for owner in ${REPOSITORY_COPY.RUNS}/*/${COPY_FILE.LOCK}/pid; do`,
  '  [ -f "$owner" ] && kill -KILL "$(cat "$owner")" 2>/dev/null',
  "done",
  "pkill -KILL -f '[c]opy-one' || true",
  "pkill -KILL -f '[g]it clone' || true",
  `rm -rf -- ${COPIES_IN_MEMORY.join(" ")} ${REPOSITORY_COPY.STAGED} ${REPOSITORY_COPY.RUNS} ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/*/*.copying`,
].join("\n");

function runFolder(run: string): string {
  return `${REPOSITORY_COPY.RUNS}/${run}`;
}

function stagedFolder(api: SandboxService, run: string): string {
  return `${credentialStagingFolder(api)}/${basename(REPOSITORY_COPY.STAGED)}/${run}`;
}

function credentialsFolder(folder: CredentialFolder, run: string): string {
  return folder.inMemory
    ? `${folder.agentHome}/${basename(REPOSITORY_COPY.RUNS)}/${run}`
    : runFolder(run);
}

function manifestOf(copies: readonly RepositoryCopy[]): string {
  return copies
    .map((copy) =>
      [
        copy.folder,
        copy.url,
        copy.branch,
        ...(copy.checkout === undefined
          ? []
          : [copy.checkout.into, copy.checkout.recordedAs, copy.checkout.fallback]),
      ].join("\t"),
    )
    .map((line) => `${line}\n`)
    .join("");
}

function outcomeOf(record: string): CopyOutcome | undefined {
  const [folder, kind, ...said] = record.split("\n");

  if (folder === undefined || folder === "") return undefined;

  if (kind === COPY_OUTCOME.LANDED) {
    return { folder, outcome: COPY_OUTCOME.LANDED, reason: undefined };
  }

  if (kind !== COPY_OUTCOME.FAILED) return undefined;
  const reason = scrubbedOutput(said.join("\n")).trim();

  return { folder, outcome: COPY_OUTCOME.FAILED, reason: reason || undefined };
}

function progressOf(printed: string): CopyProgress {
  const records = printed.split("\0");
  const last = records.at(-1);

  const state: CopyState =
    last === COPY_STATE.DONE || last === COPY_STATE.DEAD ? last : COPY_STATE.RUNNING;

  const copying = records.find((record) => record.startsWith(COPYING_KIB));

  return {
    outcomes: records.flatMap((record) => {
      const outcome = record.startsWith(COPYING_KIB) ? undefined : outcomeOf(record);

      return outcome === undefined ? [] : [outcome];
    }),
    state,
    copyingKib: Number(copying?.slice(COPYING_KIB.length)) || 0,
  };
}

export function prunedFolders(folders: readonly string[]): CommandAsk {
  return { command: "rm", args: ["-rf", "--", ...folders] };
}

export function copyPaceFrom(now: number): CopyPace {
  return { outcomes: 0, copyingKib: 0, movedAt: now };
}

export function copyPaced(pace: CopyPace, progress: CopyProgress, now: number): CopyPace {
  const moved =
    progress.outcomes.length !== pace.outcomes || progress.copyingKib !== pace.copyingKib;

  return {
    outcomes: progress.outcomes.length,
    copyingKib: progress.copyingKib,
    movedAt: moved ? now : pace.movedAt,
  };
}

export function copyStalled(pace: CopyPace, now: number): boolean {
  return now - pace.movedAt >= Duration.toMillis(COPY_STALL.AFTER);
}

function stagedPathsOf(
  api: SandboxService,
  run: string,
  files: readonly PlacedFile[],
): readonly string[] {
  return files.map((file) => `${stagedFolder(api, run)}/${file.name}`);
}

const placedFrom = Effect.fn("web/copyFilesPlacedFrom")(function* (
  readied: ReadiedFolder,
  api: SandboxService,
  target: SandboxTarget,
  run: string,
  files: readonly PlacedFile[],
) {
  yield* readied.stage(
    files.map((file) => ({
      path: `${stagedFolder(api, run)}/${file.name}`,
      contents: file.contents,
      mode: file.mode,
    })),
  );

  const placed = yield* ranWithCredentialFolder(api, target, (folder) => ({
    command: "sudo",
    args: [
      "-n",
      "bash",
      "-c",
      PLACED_SCRIPT,
      "placed",
      REPOSITORY_COPY.RUNS,
      stagedFolder(api, run),
      runFolder(run),
      ...files.flatMap((file) => [
        file.name,
        file.mode.toString(8).padStart(4, "0"),
        file.name === COPY_FILE.CREDENTIALS ? credentialsFolder(folder, run) : runFolder(run),
      ]),
    ],
  }));

  if (placed.exitCode !== 0) {
    return yield* new SandboxUnavailable({
      detail: `a copy's run files were not placed: ${placed.stderr.trim()}`,
    });
  }
});

const filesPlaced = (
  readied: ReadiedFolder,
  api: SandboxService,
  target: SandboxTarget,
  run: string,
  files: readonly PlacedFile[],
) =>
  placedFrom(readied, api, target, run, files).pipe(
    Effect.onError(() =>
      Effect.ignore(
        api.run(target, {
          command: "bash",
          args: ["-c", STAGED_CLEARED_SCRIPT, "staged", ...stagedPathsOf(api, run, files)],
        }),
      ),
    ),
  );

function credentialsFile(credentials: readonly SandboxCredential[]): PlacedFile {
  return {
    name: COPY_FILE.CREDENTIALS,
    contents: new TextEncoder().encode(Redacted.value(cloneConfigFile(credentials))),
    mode: COPY_FILE_MODE.CREDENTIALS,
  };
}

export const copyCredentialsWritten = Effect.fn("web/copyCredentialsWritten")(function* (
  api: SandboxService,
  target: SandboxTarget,
  run: string,
  credentials: readonly SandboxCredential[],
) {
  if (credentials.length > 0) {
    const readied = yield* folderReadied(api, target);

    return yield* filesPlaced(readied, api, target, run, [credentialsFile(credentials)]);
  }

  const cleared = yield* ranWithCredentialFolder(api, target, (folder) => ({
    command: "sudo",
    args: [
      "-n",
      "bash",
      "-c",
      CREDENTIALS_CLEARED_SCRIPT,
      "credentials",
      REPOSITORY_COPY.RUNS,
      stagedFolder(api, run),
      runFolder(run),
      credentialsFolder(folder, run),
    ],
  }));

  if (cleared.exitCode !== 0) {
    return yield* new SandboxUnavailable({
      detail: `a copy's clone credentials were not cleared: ${cleared.stderr.trim()}`,
    });
  }
});

export const copiesStartedOn = Effect.fn("web/copiesStarted")(function* (
  readied: ReadiedFolder,
  api: SandboxService,
  target: SandboxTarget,
  run: string,
  copies: readonly RepositoryCopy[],
  credentials: readonly SandboxCredential[],
  held: CopyHeld,
  root: string = REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
) {
  yield* filesPlaced(readied, api, target, run, [
    {
      name: COPY_FILE.MANIFEST,
      contents: new TextEncoder().encode(manifestOf(copies)),
      mode: COPY_FILE_MODE.MANIFEST,
    },
    ...(credentials.length > 0 ? [credentialsFile(credentials)] : []),
  ]);

  return yield* api.start(
    target,
    withCredentialFolder(api, (folder) => ({
      command: "bash",
      args: ["-c", COPY_SCRIPT, "copy", runFolder(run), COPY_ONE_SCRIPT, held],
      cwd: root,
      env: {
        ...COPY_ENVIRONMENT,
        ...includedConfigEnv(`${credentialsFolder(folder, run)}/${COPY_FILE.CREDENTIALS}`),
      },
      user: AGENT_USER,
    })),
  );
});

type CopiesAsked =
  Parameters<typeof copiesStartedOn> extends [ReadiedFolder, ...infer Asked] ? Asked : never;

export const copiesStarted = (...asked: CopiesAsked) =>
  Effect.flatMap(folderReadied(asked[0], asked[1]), (readied) =>
    copiesStartedOn(readied, ...asked),
  );

export const copyProgress = Effect.fn("web/copyProgress")(function* (
  api: SandboxService,
  target: SandboxTarget,
  run: string,
  root: string = REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
) {
  const read = yield* api.run(target, {
    command: "bash",
    args: ["-c", PROGRESS_SCRIPT, "progress", runFolder(run), root],
  });

  return progressOf(read.stdout);
});

export const copiesCleared = Effect.fn("web/copiesCleared")(function* (
  api: SandboxService,
  target: SandboxTarget,
) {
  const ran = yield* api.run(target, {
    command: "sudo",
    args: ["-n", "bash", "-c", CLEARED_SCRIPT, "cleared"],
  });

  if (ran.exitCode !== 0) {
    return yield* new SandboxUnavailable({ detail: "the copies' credentials were not cleared" });
  }
});
