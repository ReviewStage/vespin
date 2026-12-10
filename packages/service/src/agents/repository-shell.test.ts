import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import {
  CHECKOUT_DIFF_FORMAT,
  CHECKOUT_DIFF_SCRIPT,
  checkoutDiffEnv,
} from "@repo/agent-runner/checkout-diff";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Redacted } from "effect";
import { expect } from "vitest";
import { cloneRepository, type RepositorySandbox } from "./repository-shell.js";

const run = promisify(execFile);

const REPOSITORY = "acme/relay";

const AGENT = { name: "Agent", email: "agent@example.invalid" } as const;

const TEAMMATE = { name: "Teammate", email: "teammate@example.invalid" } as const;

function identityOf(who: { readonly name: string; readonly email: string }) {
  return {
    GIT_AUTHOR_NAME: who.name,
    GIT_AUTHOR_EMAIL: who.email,
    GIT_COMMITTER_NAME: who.name,
    GIT_COMMITTER_EMAIL: who.email,
  };
}

function gitEnvironment(remote: string) {
  return {
    PATH: process.env.PATH ?? "",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.file://${remote}.insteadOf`,
    GIT_CONFIG_VALUE_0: `https://github.com/${REPOSITORY}.git`,
    ...identityOf(AGENT),
  };
}

async function git(
  cwd: string,
  env: Readonly<Record<string, string>>,
  ...args: string[]
): Promise<string> {
  const ran = await run("git", args, { cwd, env });

  return ran.stdout.trim();
}

function localSandbox(root: string, env: Readonly<Record<string, string>>): RepositorySandbox {
  return {
    run: async (options) => {
      const ran = await run("bash", ["-c", options.command], {
        cwd: root,
        env: { ...env, ...options.env },
      });

      return { exitCode: 0, stdout: ran.stdout, stderr: ran.stderr };
    },
    firewall: { write: () => Effect.void },
  };
}

async function upstream(root: string, env: Readonly<Record<string, string>>): Promise<string> {
  const work = join(root, "upstream");
  await mkdir(work);
  await git(work, env, "init", "--quiet", "--initial-branch=main");
  await writeFile(join(work, "README.md"), "relay\n");
  await git(work, env, "add", "-A");
  await git(work, env, "commit", "--quiet", "-m", "first");

  return work;
}

it.effect(
  "a cloud turn that merges the branch its checkout was cut from lists only the files the agent changed",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = gitEnvironment(join(root, "upstream"));
      const remote = yield* Effect.promise(() => upstream(root, env));

      yield* cloneRepository(
        localSandbox(root, env),
        { fullName: REPOSITORY, defaultBranch: "main" },
        Redacted.make("token"),
      );

      const checkout = join(root, "repository");

      const from = yield* Effect.promise(async () => {
        await git(checkout, env, "checkout", "--quiet", "-b", "agent/work");
        const tree = await git(checkout, env, "rev-parse", "HEAD^{tree}");

        return git(checkout, env, "commit-tree", tree, "-p", "HEAD", "-m", "before the turn");
      });

      yield* Effect.promise(async () => {
        const teammate = { ...env, ...identityOf(TEAMMATE) };
        await writeFile(join(remote, "landed.txt"), "on main\n");
        await git(remote, teammate, "add", "-A");
        await git(remote, teammate, "commit", "--quiet", "-m", "landed on main");

        await writeFile(join(checkout, "mine.txt"), "the agent's own\n");
        await git(checkout, env, "add", "-A");
        await git(checkout, env, "commit", "--quiet", "-m", "the agent's change");
        await git(checkout, env, "fetch", "--quiet", "origin", "main");
        await git(checkout, env, "merge", "--quiet", "--no-edit", "origin/main");
      });

      const listed = yield* Effect.promise(() =>
        run("sh", ["-c", CHECKOUT_DIFF_SCRIPT], {
          cwd: checkout,
          env: { ...env, ...checkoutDiffEnv({ from, to: null }, CHECKOUT_DIFF_FORMAT.NUMSTAT) },
        }),
      );

      expect(listed.stdout.split("\0").filter((field) => field !== "")).toEqual(["1\t0\tmine.txt"]);
    }),
);
