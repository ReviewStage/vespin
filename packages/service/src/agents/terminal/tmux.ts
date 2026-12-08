import { constants } from "node:os";
import type { ShellExit, TerminalSummary } from "@repo/features/terminal-wire";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { readEither } from "@repo/wire/effect";
import { Result } from "effect";
import { unparsedWire, wireUuidSchema } from "../../core.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";

export const TMUX = {
  SESSION_PREFIX: "terminal-",
  TITLE_OPTION: "@terminal_title",
  RUN_ACTION_OPTION: "@run_action",
  REMAIN_OPTION: "remain-on-exit",
  START_DIRECTORY: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
  SOCKET: "terminal",
} as const;

const RUNNING_GROUP = "1";

const SHELLS: ReadonlySet<string> = new Set(["bash", "zsh", "sh", "dash", "fish"]);

const KEPT_RUN_ACTIONS = `${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/${SANDBOX_STATE_FOLDER}/run-actions`;

const RUN_ACTION_SCRIPT = [
  "umask 0002",
  'kept="$2/$3"',
  'mkdir -p "$2" 2>/dev/null && : > "$kept" 2>/dev/null',
  'bash -lc "$1"',
  "status=$?",
  'rm -f "$kept"',
  'exit "$status"',
].join("\n");

export const RUN_ACTION_PROCESS_NAME = "vespin-run-action";

const RUN_ACTION_PROCESS = ["sh", "-c", RUN_ACTION_SCRIPT, RUN_ACTION_PROCESS_NAME] as const;

const READ_KEPT_ACTION = `action=$(tmux show-options -qv -t "$1" ${TMUX.RUN_ACTION_OPTION} 2>/dev/null)`;

const FORGET_KEPT_ACTION = `if [ -n "$action" ]; then rm -f "${KEPT_RUN_ACTIONS}/$action"; fi`;

export const RUN_ACTION_SIGNAL = { TERM: "TERM", KILL: "KILL", PROBE: "0" } as const;

export type RunActionSignal = (typeof RUN_ACTION_SIGNAL)[keyof typeof RUN_ACTION_SIGNAL];

const LIST_SCRIPT = [
  "listed=$(tmux list-sessions -F '#{session_name} #{session_created}' 2>&1) || {",
  '  case "$listed" in *"no server running"*|*"rror connecting to"*) exit 0 ;; esac',
  `  printf '%s\\n' "$listed" >&2`,
  "  exit 1",
  "}",
  `field() { tmux display-message -p -t "=$1:" "$2" | base64 | tr -d '\\n'; }`,
  `group() { kill -0 "-$(tmux display-message -p -t "=$1:" '#{pane_pid}')" 2>/dev/null && echo 1 || echo 0; }`,
  `printf '%s\\n' "$listed" | while read -r name created; do`,
  `  case "$name" in ${TMUX.SESSION_PREFIX}*) ;; *) continue ;; esac`,
  `  printf '%s %s %s %s %s %s %s %s\\n' "$name" "$created" "$(field "$name" '#{${TMUX.TITLE_OPTION}}')" "$(field "$name" '#{pane_current_command}')" "$(field "$name" '#{pane_current_path}')" "$(field "$name" '#{${TMUX.RUN_ACTION_OPTION}}')" "$(field "$name" '#{pane_dead} #{pane_dead_status} #{pane_dead_signal}')" "$(group "$name")"`,
  "done",
].join("\n");

function fieldOf(encoded: string | undefined): string {
  return Buffer.from(encoded ?? "", "base64")
    .toString("utf8")
    .replace(/\n$/, "");
}

const readId = readEither(wireUuidSchema);

const SIGNALS = new Map<string, number>(Object.entries(constants.signals));

function sessionOf(terminalId: string): string {
  return `${TMUX.SESSION_PREFIX}${terminalId}`;
}

function targetOf(terminalId: string): string {
  return `=${sessionOf(terminalId)}`;
}

function optionTargetOf(terminalId: string): string {
  return `${targetOf(terminalId)}:`;
}

function script(text: string, args: readonly string[] = []): CommandAsk {
  return {
    command: "sh",
    args: ["-c", `tmux() { command tmux -L ${TMUX.SOCKET} "$@"; }\n${text}`, "sh", ...args],
  };
}

function tmux(args: readonly string[]): CommandAsk {
  return script(`exec tmux -L ${TMUX.SOCKET} "$@"`, args);
}

export function listTerminals(): CommandAsk {
  return script(LIST_SCRIPT);
}

export function startTerminal(
  terminalId: string,
  title: string | undefined,
  environment: Readonly<Record<string, string>>,
): CommandAsk {
  const start = [
    ...["new-session", "-d", "-s", sessionOf(terminalId), "-c", TMUX.START_DIRECTORY],
    ...environmentOf(environment),
  ];

  return tmux(
    title === undefined
      ? start
      : [...start, ";", "set-option", "-t", optionTargetOf(terminalId), TMUX.TITLE_OPTION, title],
  );
}

function literal(word: string): string {
  return word.endsWith(";") ? `${word.slice(0, -1)}\\;` : word;
}

export interface RunActionStart {
  readonly actionId: string;
  readonly label: string;
  readonly command: string;
  readonly environment: Readonly<Record<string, string>>;
}

function environmentOf(environment: Readonly<Record<string, string>>): readonly string[] {
  return Object.entries(environment).flatMap(([name, value]) => [
    "-e",
    literal(`${name}=${value}`),
  ]);
}

function processOf(run: RunActionStart): readonly string[] {
  return [...RUN_ACTION_PROCESS, literal(run.command), KEPT_RUN_ACTIONS, literal(run.actionId)];
}

export function startRunAction(terminalId: string, run: RunActionStart): CommandAsk {
  const target = optionTargetOf(terminalId);
  const unmarked = `#{==:#{${TMUX.RUN_ACTION_OPTION}},}`;

  return script(
    [
      "target=$1 && shift",
      `if tmux has-session -t "$target" 2>/dev/null; then`,
      `  exec tmux -L ${TMUX.SOCKET} if-shell -F -t "$target:" '${unmarked}' "kill-session -t $target" ";" "$@"`,
      "fi",
      `exec tmux -L ${TMUX.SOCKET} "$@"`,
    ].join("\n"),
    [
      targetOf(terminalId),
      ...["new-session", "-d", "-s", sessionOf(terminalId), "-c", TMUX.START_DIRECTORY],
      ...environmentOf(run.environment),
      ...processOf(run),
      ...[";", "set-option", "-w", "-t", target, TMUX.REMAIN_OPTION, "on"],
      ...[";", "set-option", "-t", target, TMUX.TITLE_OPTION, literal(run.label)],
      ...[";", "set-option", "-t", target, TMUX.RUN_ACTION_OPTION, run.actionId],
    ],
  );
}

export function rerunAction(terminalId: string, run: RunActionStart): CommandAsk {
  const target = optionTargetOf(terminalId);

  return tmux([
    ...["respawn-pane", "-t", target, "-c", TMUX.START_DIRECTORY],
    ...environmentOf(run.environment),
    ...processOf(run),
    ...[";", "set-option", "-t", target, TMUX.TITLE_OPTION, literal(run.label)],
  ]);
}

export const RUN_ACTION_EXIT = {
  NO_SESSION: 3,
  ENDED: 4,
} as const;

export function signalRunAction(terminalId: string, signal: RunActionSignal): CommandAsk {
  return script(
    [
      `group=$(tmux display-message -p -t "$1" '#{pane_pid}' 2>/dev/null) || exit ${RUN_ACTION_EXIT.NO_SESSION}`,
      `[ -n "$group" ] || exit ${RUN_ACTION_EXIT.NO_SESSION}`,
      `kill -"$2" "-$group" 2>/dev/null`,
      ...(signal === RUN_ACTION_SIGNAL.PROBE ? [] : [READ_KEPT_ACTION, FORGET_KEPT_ACTION]),
      `kill -0 "-$group" 2>/dev/null || exit ${RUN_ACTION_EXIT.ENDED}`,
    ].join("\n"),
    [optionTargetOf(terminalId), signal],
  );
}

export function attachTerminal(terminalId: string): CommandAsk {
  return script(
    [
      `if [ -n "$(tmux show-options -qv -t "$2" ${TMUX.RUN_ACTION_OPTION} 2>/dev/null)" ]; then`,
      `  exec tmux -L ${TMUX.SOCKET} attach-session -f read-only -t "$1"`,
      "fi",
      `exec tmux -L ${TMUX.SOCKET} new-session -A -s "$3" -c "$4"`,
    ].join("\n"),
    [targetOf(terminalId), optionTargetOf(terminalId), sessionOf(terminalId), TMUX.START_DIRECTORY],
  );
}

export const TMUX_EXIT = { NO_SESSION: 3 } as const;

export function holdsTerminal(terminalId: string): CommandAsk {
  return script(
    [
      `tmux has-session -t "$1" 2>/dev/null || exit ${TMUX_EXIT.NO_SESSION}`,
      `tmux show-options -qv -t "$2" ${TMUX.RUN_ACTION_OPTION}`,
    ].join("\n"),
    [targetOf(terminalId), optionTargetOf(terminalId)],
  );
}

export function renameTerminal(terminalId: string, title: string): CommandAsk {
  return tmux(["set-option", "-t", optionTargetOf(terminalId), TMUX.TITLE_OPTION, title]);
}

export function killTerminal(terminalId: string): CommandAsk {
  return script(
    [
      READ_KEPT_ACTION,
      'tmux kill-session -t "$2"',
      "status=$?",
      FORGET_KEPT_ACTION,
      'exit "$status"',
    ].join("\n"),
    [optionTargetOf(terminalId), targetOf(terminalId)],
  );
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

function signalOf(printed: string): number | undefined {
  if (/^\d+$/.test(printed)) return Number(printed);

  return SIGNALS.get(`SIG${printed}`);
}

function exitOf(pane: string): ShellExit | undefined {
  const [dead, status, signal] = pane.split(" ");

  if (dead !== "1") return undefined;
  const signaled = signal === undefined || signal === "" ? undefined : signalOf(signal);

  if (signaled !== undefined) return { signal: signaled };

  return { code: Number(status === undefined || status === "" ? 0 : status) };
}

export function terminalsOf(run: CommandRun): readonly TerminalSummary[] | undefined {
  if (run.exitCode !== 0) return undefined;

  const listed = run.stdout.split("\n").flatMap((line) => {
    const [name, created, title, command, cwd, runAction, pane, group] = line.split(" ");

    if (name === undefined || !name.startsWith(TMUX.SESSION_PREFIX)) return [];
    const id = readId(unparsedWire(name.slice(TMUX.SESSION_PREFIX.length)));

    if (Result.isFailure(id)) return [];
    const foreground = fieldOf(command);
    const named = fieldOf(title);
    const action = fieldOf(runAction);
    const exited = action === "" || group === RUNNING_GROUP ? undefined : exitOf(fieldOf(pane));

    return [
      {
        created: Number(created ?? 0),
        terminal: {
          id: id.success,
          title: named === "" ? foreground : named,
          command: foreground,
          cwd: fieldOf(cwd),
          running:
            action === "" ? foreground !== "" && !SHELLS.has(foreground) : exited === undefined,
          ...(action !== "" && { runAction: action }),
          ...(exited !== undefined && { exited }),
        },
      },
    ];
  });

  return listed.sort((a, b) => a.created - b.created).map((row) => row.terminal);
}
