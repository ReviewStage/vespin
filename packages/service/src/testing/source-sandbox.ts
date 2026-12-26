import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { type MemorySandbox, type MemorySandboxHooks, memorySandbox } from "@repo/sandbox/testing";
import { REPOSITORY_SANDBOX_CONTRACT } from "../agents/repository-sandbox-contract.js";
import { agentUserAsk } from "./agent-user-command.js";

export const SOURCE_SANDBOX = {
  SESSION: "wrun_source",
  NAME: "agent-sandbox-source",
} as const;

function gitEnvironment(home: string): NodeJS.ProcessEnv {
  return { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
}

const NOT_THE_CHECKOUT_OWNER: CommandRun = {
  exitCode: 128,
  stdout: "",
  stderr: "fatal: Unable to create '/workspace/repository/.git/index.lock': Permission denied",
};

function ranInCheckout(source: SourceCheckout, asked: CommandAsk): CommandRun {
  const ask = agentUserAsk(asked);

  if (ask === undefined) return NOT_THE_CHECKOUT_OWNER;

  const done = spawnSync(ask.command, ask.args, {
    cwd: source.checkout,
    env: { ...gitEnvironment(source.root), ...ask.env },
    encoding: "utf8",
  });

  return { exitCode: done.status ?? 1, stdout: done.stdout, stderr: done.stderr };
}

export interface SourceCheckout {
  readonly root: string;
  readonly remote: string;
  readonly checkout: string;
  readonly sh: (cwd: string, command: string, ...args: string[]) => string;
}

export function sourceCheckout(root: string): SourceCheckout {
  const sh = (cwd: string, command: string, ...args: string[]) =>
    execFileSync(command, args, {
      cwd,
      env: gitEnvironment(root),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();

  const remote = join(root, "remote.git");
  const checkout = join(root, "checkout");
  mkdirSync(checkout);
  sh(root, "git", "init", "--quiet", "--bare", "--initial-branch=main", remote);
  sh(checkout, "git", "init", "--quiet", "--initial-branch=main");
  sh(checkout, "git", "remote", "add", "origin", remote);
  sh(checkout, "git", "config", "user.name", "Fixture Developer");
  sh(checkout, "git", "config", "user.email", "developer@example.invalid");
  writeFileSync(join(checkout, ".gitignore"), "dist/\n");
  writeFileSync(join(checkout, "invites.ts"), "export const ttl = 1;\n");
  writeFileSync(join(checkout, "mailer.ts"), "export const from = 'a';\n");
  sh(checkout, "git", "add", "-A");
  sh(checkout, "git", "commit", "--quiet", "-m", "Start invites");
  sh(checkout, "git", "push", "--quiet", "origin", "main");
  sh(checkout, "git", "remote", "set-head", "origin", "main");

  return { root, remote, checkout, sh };
}

export function workspaceCheckout(root: string, folder: string): SourceCheckout {
  const at = join(root, "checkouts", folder);
  mkdirSync(at, { recursive: true });
  const source = sourceCheckout(at);
  mkdirSync(dirname(join(root, folder)), { recursive: true });
  symlinkSync(source.checkout, join(root, folder));

  return source;
}

export function ranInWorkspace(root: string, asked: CommandAsk): CommandRun {
  const ask = agentUserAsk(asked);

  if (ask === undefined) return NOT_THE_CHECKOUT_OWNER;
  const { WORKSPACE } = REPOSITORY_SANDBOX_CONTRACT.PATH;

  const placed = (path: string) =>
    path === WORKSPACE || path.startsWith(`${WORKSPACE}/`)
      ? `${root}${path.slice(WORKSPACE.length)}`
      : path;

  const done = spawnSync(ask.command, ask.args.map(placed), {
    cwd: placed(ask.cwd ?? WORKSPACE),
    env: { ...gitEnvironment(root), ...ask.env },
    encoding: "utf8",
  });

  return {
    exitCode: done.status ?? 1,
    stdout: done.stdout.replaceAll(root, WORKSPACE),
    stderr: done.stderr,
  };
}

export interface SourceSandbox {
  readonly memory: MemorySandbox;
  readonly envs: Readonly<Record<string, string>>[];
}

export function sourceSandbox(
  source: SourceCheckout,
  answered: (ask: CommandAsk) => CommandRun = (ask) => ranInCheckout(source, ask),
  hooks: Pick<MemorySandboxHooks, "pauses" | "keepsNoSnapshots"> = {},
): SourceSandbox {
  const envs: SourceSandbox["envs"] = [];

  const memory = memorySandbox({
    ...hooks,
    run: ({ ask, running }) => {
      assert.equal(ask.cwd, REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT);
      assert.equal(running, memory.state.sandboxes.get(SOURCE_SANDBOX.NAME)?.running);
      envs.push(ask.env ?? {});

      return answered(ask);
    },
  });

  memory.stand({ name: SOURCE_SANDBOX.NAME });

  return { memory, envs };
}
