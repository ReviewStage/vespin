import { sudoCommand } from "./sudo-command.js";
import type { DetachedCommandAsk } from "./vocabulary.js";

const IN_FOLDER = 'cd "$1" || exit 1; shift; exec "$@"';

const SHARED_UMASK = "umask 0022";

const SET_TARGET_HOME = "-H";

export type CommandEnv = Readonly<Record<string, string>>;

function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

function inFolder(cwd: string | undefined): readonly string[] {
  return cwd === undefined ? [] : ["bash", "-c", IN_FOLDER, "bash", cwd];
}

export function commandWords(ask: DetachedCommandAsk): readonly string[] {
  const target = [ask.command, ...ask.args];

  if ("user" in ask) {
    return sudoCommand([SET_TARGET_HOME, "-u", ask.user], Object.keys(ask.env ?? {}), [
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
