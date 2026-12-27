import { sudoCommand } from "./sudo-command.js";
import type { DetachedCommandAsk } from "./vocabulary.js";

const IN_FOLDER = 'cd "$1" || exit 1; shift; exec "$@"';

const SHARED_UMASK = "umask 0022";

const SET_TARGET_HOME = "-H";

const SUDO_SET_NAMES: ReadonlySet<string> = new Set(["HOME", "USER", "LOGNAME"]);

export type CommandEnv = Readonly<Record<string, string>>;

function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

function inFolder(cwd: string | undefined): readonly string[] {
  return cwd === undefined ? [] : ["bash", "-c", IN_FOLDER, "bash", cwd];
}

export function outerEnv(ask: DetachedCommandAsk): CommandEnv | undefined {
  if (ask.env === undefined || !("user" in ask)) return ask.env;

  return Object.fromEntries(Object.entries(ask.env).filter(([name]) => !SUDO_SET_NAMES.has(name)));
}

export function commandWords(ask: DetachedCommandAsk): readonly string[] {
  const target = [ask.command, ...ask.args];

  if ("user" in ask) {
    return sudoCommand([SET_TARGET_HOME, "-u", ask.user], Object.keys(outerEnv(ask) ?? {}), [
      ...inFolder(ask.cwd ?? `/home/${ask.user}`),
      ...target,
    ]);
  }

  return ask.sudo
    ? sudoCommand([], Object.keys(ask.env ?? {}), [...inFolder(ask.cwd), ...target])
    : target;
}

export function runsInPlace(ask: DetachedCommandAsk): boolean {
  return !("user" in ask) && !ask.sudo;
}

export function commandLine(words: readonly string[]): string {
  return `${SHARED_UMASK}; exec ${words.map(shellWord).join(" ")}`;
}
