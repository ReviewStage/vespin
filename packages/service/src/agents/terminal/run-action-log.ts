import type { ShellExit, TerminalSummary } from "@repo/features/terminal-wire";
import { RUN_ACTION_OUTPUT } from "@repo/features/terminal-wire";
import {
  COMMAND_GONE,
  type CommandAsk,
  type CommandExit,
  type CommandRun,
  type DetachedCommandAsk,
} from "@repo/sandbox";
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
    COMMAND: "command",
    TITLE: "title",
    STARTED: "started",
  },
  SHELL_TIER_FILE: {
    PID: "pid",
    BOOT: "boot",
  },
  BOOT_ID: "/proc/sys/kernel/random/boot_id",
  STOP_GRACE_SECONDS: 5,
  KILLED_EXIT: 137,
  SETTLE_POLLS: 30,
} as const;

export const RUN_LOG_EXIT = { NO_RUN: 3, CLAIMED: 4, NATIVE: 5 } as const;

const NO_COMMAND = "-";

const CLAIM_SUFFIX = ".claim";

export const KEPT_RUN_ACTIONS = `${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/${SANDBOX_STATE_FOLDER}/run-actions`;

export const RUN_ACTION_PROCESS_NAME = "vespin-run-action";

const RUN_STATE = {
  RUNNING: "running",
  EXITED: "exited",
  ENDED: "ended",
  NATIVE: "native",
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

export interface RunStanding {
  readonly running: boolean;
  readonly exited?: ShellExit;
}

export interface NativeRun {
  readonly commandId: string;
}

export type RunPending = RunStanding | NativeRun;

export interface ListedRun {
  readonly summary: Omit<TerminalSummary, "running" | "exited">;
  readonly pending: RunPending;
}

export interface LogRead {
  readonly read: Omit<RunActionRead, "running" | "exited">;
  readonly pending: RunPending;
}

const { FILE, SHELL_TIER_FILE } = RUN_ACTION_LOG;

const SHELL_TIER_ALIVE_SCRIPT = [
  "this_boot() {",
  `  [ "$(cat "$1/${SHELL_TIER_FILE.BOOT}" 2>/dev/null)" = "$(cat ${RUN_ACTION_LOG.BOOT_ID} 2>/dev/null)" ]`,
  "}",
  "alive() {",
  `  this_boot "$1" && kill -0 "$(cat "$1/${SHELL_TIER_FILE.PID}")" 2>/dev/null`,
  "}",
].join("\n");

const STATE_SCRIPT = [
  SHELL_TIER_ALIVE_SCRIPT,
  "own_claim=",
  "state() {",
  `  if [ -f "$1/${FILE.EXIT}" ]; then printf '${RUN_STATE.EXITED} %s' "$(cat "$1/${FILE.EXIT}")"`,
  `  elif [ -f "$1/${SHELL_TIER_FILE.PID}" ]; then`,
  `    if alive "$1"; then printf '${RUN_STATE.RUNNING}'; else printf '${RUN_STATE.ENDED}'; fi`,
  `  elif [ -s "$1/${FILE.COMMAND}" ]; then printf '${RUN_STATE.NATIVE}'`,
  `  elif [ -z "$own_claim" ] && [ -d "$1${CLAIM_SUFFIX}" ]; then printf '${RUN_STATE.RUNNING}'`,
  `  else printf '${RUN_STATE.ENDED}'`,
  "  fi",
  "}",
  "command_of() {",
  `  id=$(cat "$1/${FILE.COMMAND}" 2>/dev/null)`,
  `  printf '%s' "\${id:-${NO_COMMAND}}"`,
  "}",
].join("\n");

const LIST_SCRIPT = [
  STATE_SCRIPT,
  `for dir in "$1"/*/; do`,
  `  dir=\${dir%/}`,
  `  [ -f "$dir/${FILE.STARTED}" ] || continue`,
  `  printf '%s %s %s %s %s\\n' "$(basename "$dir")" "$(cat "$dir/${FILE.STARTED}")" "$(base64 < "$dir/${FILE.TITLE}" | tr -d '\\n')" "$(state "$dir" | tr ' ' ':')" "$(command_of "$dir")"`,
  "done",
].join("\n");

const READ_SCRIPT = [
  STATE_SCRIPT,
  `[ -d "$1" ] || exit ${RUN_LOG_EXIT.NO_RUN}`,
  `size=$(wc -c < "$1/${FILE.LOG}" 2>/dev/null || echo 0)`,
  `at=$2; [ -n "$at" ] || at=$(( size > $3 ? size - $3 : 0 ))`,
  `[ "$at" -le "$size" ] || at=$size`,
  `printf '%s %s %s %s\\n' "$at" "$(state "$1" | tr ' ' ':')" "$(cat "$1/${FILE.STARTED}")" "$(command_of "$1")"`,
  `tail -c +"$((at + 1))" "$1/${FILE.LOG}" 2>/dev/null | head -c "$4" | base64 | tr -d '\\n'`,
].join("\n");

const SHELL_TIER_STOP_SCRIPT = [
  SHELL_TIER_ALIVE_SCRIPT,
  `[ -f "$1/${SHELL_TIER_FILE.PID}" ] || exit ${RUN_LOG_EXIT.NATIVE}`,
  `ended() { [ -f "$1/${FILE.EXIT}" ]; }`,
  "settled() {",
  "  i=0",
  `  while ! ended "$1" && [ "$i" -lt ${RUN_ACTION_LOG.SETTLE_POLLS} ]; do sleep 0.2; i=$((i + 1)); done`,
  '  ended "$1"',
  "}",
  'if ended "$1" || ! alive "$1"; then exit 0; fi',
  `group="-$(cat "$1/${SHELL_TIER_FILE.PID}")"`,
  'kill -TERM "$group" 2>/dev/null',
  `setsid sh -c 'sleep ${RUN_ACTION_LOG.STOP_GRACE_SECONDS}; kill -KILL "$1" 2>/dev/null' sh "$group" > /dev/null 2>&1 < /dev/null &`,
  'settled "$1" && exit 0',
  'kill -KILL "$group" 2>/dev/null',
  'settled "$1"',
].join("\n");

const CLAIM_SCRIPT = [
  STATE_SCRIPT,
  `claim="$1${CLAIM_SUFFIX}"`,
  `mkdir -p "$(dirname "$1")"`,
  `find "$claim" -maxdepth 0 -mmin +1 -exec rmdir {} + 2>/dev/null`,
  `mkdir "$claim" 2>/dev/null || exit ${RUN_LOG_EXIT.CLAIMED}`,
  "own_claim=1",
  `[ -d "$1" ] || { printf '${RUN_STATE.ENDED} ${NO_COMMAND}'; exit 0; }`,
  `printf '%s %s' "$(state "$1" | tr ' ' ':')" "$(command_of "$1")"`,
].join("\n");

const WRAPPER_SCRIPT = [
  `dir=$1`,
  'kept="$3/$4"',
  "umask 0002",
  'mkdir -p "$3" 2>/dev/null && : > "$kept" 2>/dev/null',
  "stopped=",
  `setsid bash -lc "$2" > "$dir/${FILE.LOG}" 2>&1 < /dev/null &`,
  "child=$!",
  `trap 'stopped=1; kill -TERM "-$child" 2>/dev/null; (sleep ${RUN_ACTION_LOG.STOP_GRACE_SECONDS}; kill -KILL "-$child" 2>/dev/null) > /dev/null 2>&1 &' TERM INT HUP`,
  "while :; do",
  `  wait "$child"; status=$?`,
  `  kill -0 "$child" 2>/dev/null || break`,
  "done",
  '[ -n "$stopped" ] || rm -f "$kept"',
  `printf '%s' "$status" > "$dir/${FILE.EXIT}"`,
  'exit "$status"',
].join("\n");

export const FOLLOWED_RUN_SCRIPT = [
  `run=$1`,
  SHELL_TIER_ALIVE_SCRIPT,
  `if [ -f "$run/${SHELL_TIER_FILE.PID}" ]; then`,
  `  if [ ! -f "$run/${FILE.EXIT}" ] && alive "$run"; then`,
  `    tail -c +1 -F --pid="$(cat "$run/${SHELL_TIER_FILE.PID}")" "$run/${FILE.LOG}" 2>/dev/null`,
  `  else cat "$run/${FILE.LOG}" 2>/dev/null`,
  "  fi",
  `elif [ -f "$run/${FILE.EXIT}" ]; then cat "$run/${FILE.LOG}" 2>/dev/null`,
  "else",
  "  at=0",
  "  while :; do",
  `    ended=; { [ -f "$run/${FILE.EXIT}" ] || [ ! -d "$run" ]; } && ended=1`,
  `    size=$(wc -c < "$run/${FILE.LOG}" 2>/dev/null || echo 0)`,
  `    [ "$size" -gt "$at" ] && tail -c +"$((at + 1))" "$run/${FILE.LOG}" | head -c "$((size - at))"`,
  "    at=$size",
  '    [ -n "$ended" ] && break',
  "    sleep 0.2",
  "  done",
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

function exitOf(state: string, command: string): RunPending {
  const [kind, status] = state.split(":");

  if (kind === RUN_STATE.NATIVE && command !== NO_COMMAND) return { commandId: command };

  if (kind === RUN_STATE.RUNNING) return { running: true };
  const code = Number(status);

  if (kind !== RUN_STATE.EXITED || status === undefined || !Number.isInteger(code)) {
    return { running: false };
  }

  return { running: false, exited: { code } };
}

export function isNativeRun(pending: RunPending): pending is NativeRun {
  return "commandId" in pending;
}

export function nativeStandingOf(exit: CommandExit): RunStanding {
  if (exit === null) return { running: true };

  if (exit === COMMAND_GONE || exit < 0) return { running: false };

  return { running: false, exited: { code: exit } };
}

export function listRuns(): CommandAsk {
  return shell(LIST_SCRIPT, [RUN_ACTION_LOG.ROOT]);
}

export function runsOf(run: CommandRun): readonly ListedRun[] | undefined {
  if (run.exitCode !== 0) return undefined;

  const listed = run.stdout.split("\n").flatMap((line) => {
    const [name, started, title, state, command] = line.split(" ");
    const id = readId(unparsedWire(name ?? ""));

    if (Result.isFailure(id) || state === undefined) return [];

    return [
      {
        started: Number(started ?? 0),
        run: {
          summary: {
            id: id.success,
            title: textOf(title ?? ""),
            command: "",
            cwd: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
            runAction: id.success,
          },
          pending: exitOf(state, command ?? NO_COMMAND),
        },
      },
    ];
  });

  return listed.sort((a, b) => a.started - b.started).map((row) => row.run);
}

export function claimedRun(actionId: string): CommandAsk {
  return shell(CLAIM_SCRIPT, [runFolderOf(actionId)]);
}

export function claimedPendingOf(run: CommandRun): RunPending | undefined {
  if (run.exitCode !== 0) return undefined;
  const [state, command] = run.stdout.trim().split(" ");

  return state === undefined ? undefined : exitOf(state, command ?? NO_COMMAND);
}

export function releasedClaim(actionId: string): CommandAsk {
  return shell(`rmdir "$1${CLAIM_SUFFIX}" 2>/dev/null; exit 0`, [runFolderOf(actionId)]);
}

export function preparedRun(run: RunActionStart): CommandAsk {
  return shell(
    [
      `rm -rf "$1" && mkdir -p "$1" || exit 1`,
      `printf '%s' "$2" > "$1/${FILE.TITLE}"`,
      `date +%s%N > "$1/${FILE.STARTED}"`,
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
  return shell(`printf '%s' "$2" > "$1/${FILE.COMMAND}"`, [runFolderOf(runId), commandId]);
}

export function stoppedShellTierRun(runId: string): CommandAsk {
  return shell(SHELL_TIER_STOP_SCRIPT, [runFolderOf(runId)]);
}

export function endRecorded(runId: string, exit: CommandExit): CommandAsk {
  const code =
    exit === null || exit === COMMAND_GONE || exit < 0 ? RUN_ACTION_LOG.KILLED_EXIT : exit;

  return shell(
    `[ ! -d "$1" ] || [ -f "$1/${FILE.EXIT}" ] || printf '%s' "$2" > "$1/${FILE.EXIT}"`,
    [runFolderOf(runId), String(code)],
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

export function logReadOf(run: CommandRun): LogRead | undefined {
  if (run.exitCode !== 0) return undefined;
  const newline = run.stdout.indexOf("\n");

  if (newline < 0) return undefined;
  const [at, state, started, command] = run.stdout.slice(0, newline).split(" ");
  const start = Number(at);

  if (!Number.isInteger(start) || start < 0 || state === undefined || started === undefined) {
    return undefined;
  }

  const data = run.stdout.slice(newline + 1).trim();
  const bytes = Buffer.from(data, "base64").length;

  return {
    read: {
      run: started,
      data,
      at: start,
      next: start + bytes,
      more: bytes >= RUN_ACTION_OUTPUT.READ_MAX_BYTES,
    },
    pending: exitOf(state, command ?? NO_COMMAND),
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
