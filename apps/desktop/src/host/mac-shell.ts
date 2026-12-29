import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { MacShell, MacShellSignal } from "@repo/host/act-port";
import type * as NodePty from "node-pty";

const FALLBACK_SHELL = "/bin/zsh";

const TERMINAL_NAME = "xterm-256color";

const TERMINAL_PROGRAM = "vespin";

const UNHANDED_ENV = /^(ELECTRON_.+|TMUX|TMUX_PANE|STY|COLUMNS|LINES)$/u;

const FALLBACK_LANG = "en_US.UTF-8";

function failureCode(cause: unknown): string {
  return cause instanceof Error && "code" in cause ? String(cause.code) : "no code";
}

let nodePty: typeof NodePty | null | undefined;

function loadedNodePty(nativeDirectory: string): typeof NodePty | null {
  if (nodePty !== undefined) return nodePty;

  try {
    const loaded: typeof NodePty = createRequire(__filename)(
      path.join(nativeDirectory, "node-pty"),
    );

    nodePty = loaded;
  } catch (cause) {
    console.error(`node-pty did not load (${failureCode(cause)}), so no shell opens on this Mac.`);
    nodePty = null;
  }

  return nodePty;
}

function isFolder(folder: string): boolean {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function shellEnvironment() {
  const handed = Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && !UNHANDED_ENV.test(entry[0]),
  );

  return {
    ...Object.fromEntries(handed),
    TERM: TERMINAL_NAME,
    TERM_PROGRAM: TERMINAL_PROGRAM,
    COLORTERM: "truecolor",
    LANG: process.env.LANG || FALLBACK_LANG,
  } satisfies Record<string, string>;
}

function commandArguments(shell: string, command: string): readonly string[] {
  return path.basename(shell) === "zsh" ? ["-l", "-i", "+m", "-c", command] : ["-l", "-c", command];
}

function groupAlive(group: number): boolean {
  try {
    process.kill(-group, 0);

    return true;
  } catch (cause) {
    return !(cause instanceof Error && "code" in cause && cause.code === "ESRCH");
  }
}

export function spawnMacShell(
  nativeDirectory: string,
  folder: string,
  cols: number,
  rows: number,
  command?: string,
): MacShell | undefined {
  const pty = loadedNodePty(nativeDirectory);

  if (pty === null || !isFolder(folder)) return undefined;
  const shell = process.env.SHELL || os.userInfo().shell || FALLBACK_SHELL;
  let running: NodePty.IPty;

  try {
    running = pty.spawn(
      shell,
      command === undefined ? ["-l"] : [...commandArguments(shell, command)],
      {
        name: TERMINAL_NAME,
        cwd: folder,
        cols,
        rows,
        encoding: null,
        env: shellEnvironment(),
      },
    );
  } catch (cause) {
    console.error(`A shell did not start on this Mac (${failureCode(cause)}).`);

    return undefined;
  }

  const bytesOf = (chunk: string | Uint8Array): Uint8Array =>
    chunk instanceof Uint8Array ? chunk : Buffer.from(chunk);

  return {
    onData: (listener) => void running.onData((chunk) => listener(bytesOf(chunk))),
    onExit: (listener) => void running.onExit(({ exitCode, signal }) => listener(exitCode, signal)),
    write: (data) => running.write(data),
    resize: (cols, rows) => {
      try {
        running.resize(cols, rows);
      } catch {}
    },
    pause: () => running.pause(),
    resume: () => running.resume(),
    kill: () => running.kill(),
    signalGroup: (signal: MacShellSignal) => {
      try {
        process.kill(-running.pid, signal);
      } catch {}
    },
    groupRuns: () => groupAlive(running.pid),
  };
}
