import type { ShellExit, TerminalSummary } from "@repo/features/terminal-wire";
import { RUN_ACTION_OUTPUT } from "@repo/features/terminal-wire";
import type { CommandAsk, CommandRun, DetachedCommandAsk } from "@repo/sandbox";
import { readEither } from "@repo/wire/effect";
import { Result } from "effect";
import { unparsedWire, wireUuidSchema } from "../../core.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";

export const RUN_ACTION_LOG = {
  ROOT: "/tmp/vespin-run-actions",
  FILE: {
    LOG: "log",
    EXIT: "exit",
    PID: "pid",
    COMMAND: "command",
    TITLE: "title",
    STARTED: "started",
    BOOT: "boot",
  },
  BOOT_ID: "/proc/sys/kernel/random/boot_id",
  STOP_GRACE_SECONDS: 5,
} as const;

export const RUN_LOG_EXIT = { NO_RUN: 3, CLAIMED: 4 } as const;

const CLAIM_SUFFIX = ".claim";

export const KEPT_RUN_ACTIONS = `${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/${SANDBOX_STATE_FOLDER}/run-actions`;

export const RUN_ACTION_PROCESS_NAME = "vespin-run-action";

const RUN_STATE = {
  RUNNING: "running",
  EXITED: "exited",
  ENDED: "ended",
} as const;

export interface RunActionStart {
  readonly actionId: string;
  readonly label: string;
  readonly command: string;
  readonly environment: Readonly<Record<string, string>>;
}

export interface RunActionRead {
  readonly run: string;
  readonly data: string;
  readonly at: number;
  readonly next: number;
  readonly more: boolean;
  readonly running: boolean;
  readonly exited?: ShellExit;
}

const { FILE } = RUN_ACTION_LOG;

const ALIVE_SCRIPT = [
  "this_boot() {",
  `  [ "$(cat "$1/${FILE.BOOT}" 2>/dev/null)" = "$(cat ${RUN_ACTION_LOG.BOOT_ID} 2>/dev/null)" ]`,
  "}",
  "alive() {",
  `  this_boot "$1" && { [ ! -f "$1/${FILE.PID}" ] || kill -0 "-$(cat "$1/${FILE.PID}")" 2>/dev/null; }`,
  "}",
].join("\n");

const STATE_SCRIPT = [
  ALIVE_SCRIPT,
  "state() {",
  `  if [ -f "$1/${FILE.EXIT}" ]; then printf '${RUN_STATE.EXITED} %s' "$(cat "$1/${FILE.EXIT}")"`,
  `  elif alive "$1"; then printf '${RUN_STATE.RUNNING}'`,
  `  else printf '${RUN_STATE.ENDED}'`,
  "  fi",
  "}",
].join("\n");

const LIST_SCRIPT = [
  STATE_SCRIPT,
  `for dir in "$1"/*/; do`,
  `  dir=\${dir%/}`,
  `  [ -f "$dir/${FILE.STARTED}" ] || continue`,
  `  printf '%s %s %s %s\\n' "$(basename "$dir")" "$(cat "$dir/${FILE.STARTED}")" "$(base64 < "$dir/${FILE.TITLE}" | tr -d '\\n')" "$(state "$dir" | tr ' ' ':')"`,
  "done",
].join("\n");

const READ_SCRIPT = [
  STATE_SCRIPT,
  "for _ in 1 2 3; do",
  `  [ -d "$1" ] || exit ${RUN_LOG_EXIT.NO_RUN}`,
  `  run=$(cat "$1/${FILE.STARTED}" 2>/dev/null)`,
  `  size=$(wc -c < "$1/${FILE.LOG}" 2>/dev/null || echo 0)`,
  `  at=$2; [ -n "$at" ] || at=$(( size > $3 ? size - $3 : 0 ))`,
  `  [ "$at" -le "$size" ] || at=$size`,
  `  standing=$(state "$1" | tr ' ' ':')`,
  `  data=$(tail -c +"$((at + 1))" "$1/${FILE.LOG}" 2>/dev/null | head -c "$4" | base64 | tr -d '\\n')`,
  `  [ "$(cat "$1/${FILE.STARTED}" 2>/dev/null)" = "$run" ] || continue`,
  `  printf '%s %s %s\\n%s' "$at" "$standing" "$run" "$data"`,
  "  exit 0",
  "done",
  "exit 1",
].join("\n");

const WRAPPER_SCRIPT = [
  `dir=$1`,
  'kept="$3/$4"',
  "umask 0002",
  'mkdir -p "$3" 2>/dev/null && : > "$kept" 2>/dev/null',
  "stopped=",
  `setsid bash -lc "$2" > "$dir/${FILE.LOG}" 2>&1 < /dev/null &`,
  "child=$!",
  `printf '%s' "$child" > "$dir/${FILE.PID}"`,
  `trap 'stopped=1; kill -TERM "-$child" 2>/dev/null; (sleep ${RUN_ACTION_LOG.STOP_GRACE_SECONDS}; kill -KILL "-$child" 2>/dev/null) > /dev/null 2>&1 &' TERM INT HUP`,
  "while :; do",
  `  wait "$child"; status=$?`,
  `  kill -0 "$child" 2>/dev/null || break`,
  "done",
  'while kill -0 "-$child" 2>/dev/null; do sleep 1 & wait $!; done',
  '[ -n "$stopped" ] || rm -f "$kept"',
  `printf '%s' "$status" > "$dir/${FILE.EXIT}"`,
].join("\n");

export const FOLLOWED_RUN_SCRIPT = [
  `run=$1`,
  ALIVE_SCRIPT,
  "waited=0",
  `while [ ! -f "$run/${FILE.PID}" ] && [ ! -f "$run/${FILE.EXIT}" ] && this_boot "$run" && [ "$waited" -lt 50 ]; do sleep 0.2; waited=$((waited + 1)); done`,
  `if [ -f "$run/${FILE.PID}" ] && [ ! -f "$run/${FILE.EXIT}" ] && alive "$run"; then`,
  `  tail -c +1 -F "$run/${FILE.LOG}" 2>/dev/null &`,
  "  follower=$!",
  `  while [ ! -f "$run/${FILE.EXIT}" ] && alive "$run"; do sleep 0.5; done`,
  '  sleep 0.5; kill "$follower" 2>/dev/null; wait "$follower" 2>/dev/null',
  `else cat "$run/${FILE.LOG}" 2>/dev/null`,
  "fi",
  `for _ in 1 2 3 4 5; do [ -f "$run/${FILE.EXIT}" ] && break; sleep 0.2; done`,
  `exit "$(cat "$run/${FILE.EXIT}" 2>/dev/null || echo 0)"`,
].join("\n");

const readId = readEither(wireUuidSchema);

function shell(text: string, args: readonly string[]): CommandAsk {
  return { command: "sh", args: ["-c", text, "sh", ...args] };
}

export function runFolderOf(runId: string): string {
  return `${RUN_ACTION_LOG.ROOT}/${runId}`;
}

function textOf(encoded: string): string {
  return Buffer.from(encoded, "base64").toString("utf8");
}

interface RunStanding {
  readonly running: boolean;
  readonly exited?: ShellExit;
}

function exitOf(state: string): RunStanding {
  const [kind, status] = state.split(":");

  if (kind === RUN_STATE.RUNNING) return { running: true };
  const code = Number(status);

  if (kind !== RUN_STATE.EXITED || status === undefined || !Number.isInteger(code)) {
    return { running: false };
  }

  return { running: false, exited: { code } };
}

export function listRuns(): CommandAsk {
  return shell(LIST_SCRIPT, [RUN_ACTION_LOG.ROOT]);
}

export function runsOf(run: CommandRun): readonly TerminalSummary[] | undefined {
  if (run.exitCode !== 0) return undefined;

  const listed = run.stdout.split("\n").flatMap((line) => {
    const [name, started, title, state] = line.split(" ");
    const id = readId(unparsedWire(name ?? ""));

    if (Result.isFailure(id) || state === undefined) return [];

    return [
      {
        started: Number(started ?? 0),
        terminal: {
          id: id.success,
          title: textOf(title ?? ""),
          command: "",
          cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
          runAction: id.success,
          ...exitOf(state),
        },
      },
    ];
  });

  return listed.sort((a, b) => a.started - b.started).map((row) => row.terminal);
}

export function preparedRun(run: RunActionStart): CommandAsk {
  return shell(
    [
      `claim="$1${CLAIM_SUFFIX}"`,
      `mkdir -p "$(dirname "$1")"`,
      `find "$claim" -maxdepth 0 -mmin +1 -exec rmdir {} + 2>/dev/null`,
      ALIVE_SCRIPT,
      `mkdir "$claim" 2>/dev/null || exit ${RUN_LOG_EXIT.CLAIMED}`,
      `if [ -f "$1/${FILE.PID}" ] && [ ! -f "$1/${FILE.EXIT}" ] && alive "$1"; then`,
      `  rmdir "$claim"`,
      `  exit ${RUN_LOG_EXIT.CLAIMED}`,
      "fi",
      `rm -rf "$1" && mkdir -p "$1" || exit 1`,
      `printf '%s' "$2" > "$1/${FILE.TITLE}"`,
      `date +%s%N > "$1/${FILE.STARTED}"`,
      `cat ${RUN_ACTION_LOG.BOOT_ID} > "$1/${FILE.BOOT}" 2>/dev/null || : > "$1/${FILE.BOOT}"`,
    ].join("\n"),
    [runFolderOf(run.actionId), run.label],
  );
}

export function runProcess(run: RunActionStart): DetachedCommandAsk {
  return {
    command: "sh",
    args: [
      "-c",
      WRAPPER_SCRIPT,
      RUN_ACTION_PROCESS_NAME,
      runFolderOf(run.actionId),
      run.command,
      KEPT_RUN_ACTIONS,
      run.actionId,
    ],
    cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
    env: run.environment,
    sudo: false,
  };
}

export function recordedCommand(runId: string, commandId: string): CommandAsk {
  return shell(
    [
      `printf '%s' "$2" > "$1/${FILE.COMMAND}" || exit 1`,
      `rmdir "$1${CLAIM_SUFFIX}" 2>/dev/null`,
      "exit 0",
    ].join("\n"),
    [runFolderOf(runId), commandId],
  );
}

export function commandOf(runId: string): CommandAsk {
  return shell(`cat "$1/${FILE.COMMAND}" 2>/dev/null || true`, [runFolderOf(runId)]);
}

export function forgottenRun(runId: string): CommandAsk {
  return shell(`rm -rf "$1" "$1${CLAIM_SUFFIX}"`, [runFolderOf(runId)]);
}

export function holdsRun(runId: string): CommandAsk {
  return shell(`[ -d "$1" ] || exit ${RUN_LOG_EXIT.NO_RUN}`, [runFolderOf(runId)]);
}

export function readLog(runId: string, at: number | undefined): CommandAsk {
  return shell(READ_SCRIPT, [
    runFolderOf(runId),
    at === undefined ? "" : String(at),
    String(RUN_ACTION_OUTPUT.TAIL_BYTES),
    String(RUN_ACTION_OUTPUT.READ_MAX_BYTES),
  ]);
}

export function logReadOf(run: CommandRun): RunActionRead | undefined {
  if (run.exitCode !== 0) return undefined;
  const newline = run.stdout.indexOf("\n");

  if (newline < 0) return undefined;
  const [at, state, started] = run.stdout.slice(0, newline).split(" ");
  const start = Number(at);

  if (!Number.isInteger(start) || start < 0 || state === undefined || started === undefined) {
    return undefined;
  }

  const data = run.stdout.slice(newline + 1).trim();
  const bytes = Buffer.from(data, "base64").length;

  return {
    run: started,
    data,
    at: start,
    next: start + bytes,
    more: bytes >= RUN_ACTION_OUTPUT.READ_MAX_BYTES,
    ...exitOf(state),
  };
}

export function listKeptRunActions(): CommandAsk {
  return { command: "ls", args: ["-1A", KEPT_RUN_ACTIONS] };
}

export function forgetKeptRunActions(actionIds: readonly string[]): CommandAsk {
  return { command: "rm", args: ["-f", ...actionIds.map((id) => `${KEPT_RUN_ACTIONS}/${id}`)] };
}

export function keptRunActionsOf(run: CommandRun): readonly string[] {
  if (run.exitCode !== 0) return [];

  return run.stdout.split("\n").filter((line) => line !== "");
}
