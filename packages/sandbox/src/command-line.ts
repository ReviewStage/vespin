import type { CommandAsk, DetachedCommandAsk } from "./vocabulary.js";

export const IN_FOLDER = 'cd "$1" || exit 1; shift; exec "$@"';

export const ENV_FOLDER = "/tmp/.sandbox-env";

export const ENV_READ = 'eval "$(cat)" || exit 1; exec "$@" < /dev/null';

export const ENV_HANDOFF = { OPEN: "3<", PASS: "<&3", AND: "&&" } as const;

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/u;

const SUDO = "sudo";

export type CommandEnv = Readonly<Record<string, string>>;

export function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

export function hasEnv(env: CommandEnv | undefined): env is CommandEnv {
  return env !== undefined && Object.keys(env).length > 0;
}

export function envFileContents(env: CommandEnv): string {
  return Object.entries(env)
    .map(([key, value]) => {
      if (!ENV_KEY.test(key)) throw new Error(`an env name a shell cannot set: ${key}`);

      return `export ${key}=${shellWord(value)}\n`;
    })
    .join("");
}

function inFolder(cwd: string | undefined): readonly string[] {
  return cwd === undefined ? [] : ["bash", "-c", IN_FOLDER, "bash", cwd];
}

function envRead(envFile: string | undefined): readonly string[] {
  return envFile === undefined ? [] : ["bash", "-c", ENV_READ, "bash"];
}

function wordsOf(ask: DetachedCommandAsk, envFile: string | undefined): readonly string[] {
  const target = [ask.command, ...ask.args];

  if ("user" in ask) {
    return [
      SUDO,
      "-u",
      ask.user,
      "--",
      ...envRead(envFile),
      ...inFolder(ask.cwd ?? `/home/${ask.user}`),
      ...target,
    ];
  }

  return ask.sudo
    ? [SUDO, "--", ...envRead(envFile), ...inFolder(ask.cwd), ...target]
    : [...envRead(envFile), ...target];
}

function lineOf(words: readonly string[], envFile: string | undefined): string {
  const run = `exec ${words.map(shellWord).join(" ")}`;

  if (envFile === undefined) return run;
  const file = shellWord(envFile);
  const { OPEN, PASS, AND } = ENV_HANDOFF;

  return `exec ${OPEN} ${file} ${AND} rm -f ${file} ${AND} ${run} ${PASS}`;
}

export function plainCommandLine(ask: CommandAsk, envFile?: string): string {
  return lineOf([...envRead(envFile), ask.command, ...ask.args], envFile);
}

export function detachedCommandLine(ask: DetachedCommandAsk, envFile?: string): string {
  return lineOf(wordsOf(ask, envFile), envFile);
}

export function detachedRunsInPlace(ask: DetachedCommandAsk): boolean {
  return !("user" in ask) && !ask.sudo;
}
