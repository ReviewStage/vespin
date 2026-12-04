import type { CommandAsk, DetachedCommandAsk } from "./vocabulary.js";

export const IN_FOLDER = 'cd "$1" || exit 1; shift; exec "$@"';

const SUDO = "sudo";

export function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

function envWords(env: Readonly<Record<string, string>> | undefined): readonly string[] {
  const entries = Object.entries(env ?? {});

  return entries.length === 0 ? [] : ["env", ...entries.map(([key, value]) => `${key}=${value}`)];
}

function inFolder(cwd: string | undefined): readonly string[] {
  return cwd === undefined ? [] : ["bash", "-c", IN_FOLDER, "bash", cwd];
}

function wordsOf(ask: DetachedCommandAsk): readonly string[] {
  const target = [...envWords(ask.env), ask.command, ...ask.args];

  if ("user" in ask) {
    return [SUDO, "-u", ask.user, "--", ...inFolder(ask.cwd ?? `/home/${ask.user}`), ...target];
  }

  return ask.sudo ? [SUDO, "--", ...inFolder(ask.cwd), ...target] : [ask.command, ...ask.args];
}

function lineOf(words: readonly string[]): string {
  return `exec ${words.map(shellWord).join(" ")}`;
}

export function plainCommandLine(ask: CommandAsk): string {
  return lineOf([ask.command, ...ask.args]);
}

export function detachedCommandLine(ask: DetachedCommandAsk): string {
  return lineOf(wordsOf(ask));
}

export function detachedRunsInPlace(ask: DetachedCommandAsk): boolean {
  return !("user" in ask) && !ask.sudo;
}
