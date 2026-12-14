import type { DetachedCommandAsk } from "./vocabulary.js";

const IN_FOLDER = 'cd "$1" || exit 1; shift; exec "$@"';

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/u;

const SUDO = "sudo";

const SHARED_UMASK = "umask 0022";

const PRESERVE_ENV = "--preserve-env=";

const SET_TARGET_HOME = "-H";

const SUDO_SET_NAMES: ReadonlySet<string> = new Set(["HOME", "USER", "LOGNAME"]);

export type CommandEnv = Readonly<Record<string, string>>;

function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

function inFolder(cwd: string | undefined): readonly string[] {
  return cwd === undefined ? [] : ["bash", "-c", IN_FOLDER, "bash", cwd];
}

function envKept(env: CommandEnv | undefined): readonly string[] {
  const names = Object.keys(env ?? {});

  for (const name of names) {
    if (!ENV_KEY.test(name)) throw new Error(`an env name sudo cannot keep: ${name}`);
  }

  return names.length === 0 ? [] : [`${PRESERVE_ENV}${names.join(",")}`];
}

export function outerEnv(ask: DetachedCommandAsk): CommandEnv | undefined {
  if (ask.env === undefined || !("user" in ask)) return ask.env;

  return Object.fromEntries(Object.entries(ask.env).filter(([name]) => !SUDO_SET_NAMES.has(name)));
}

export function commandWords(ask: DetachedCommandAsk): readonly string[] {
  const target = [ask.command, ...ask.args];

  if ("user" in ask) {
    return [
      SUDO,
      SET_TARGET_HOME,
      "-u",
      ask.user,
      ...envKept(outerEnv(ask)),
      "--",
      ...inFolder(ask.cwd ?? `/home/${ask.user}`),
      ...target,
    ];
  }

  return ask.sudo ? [SUDO, ...envKept(ask.env), "--", ...inFolder(ask.cwd), ...target] : target;
}

export function runsInPlace(ask: DetachedCommandAsk): boolean {
  return !("user" in ask) && !ask.sudo;
}

export function commandLine(words: readonly string[]): string {
  return `${SHARED_UMASK}; exec ${words.map(shellWord).join(" ")}`;
}
