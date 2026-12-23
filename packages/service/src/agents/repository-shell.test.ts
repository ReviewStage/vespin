import { execFile, spawnSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import {
  CHECKOUT_DIFF_FORMAT,
  CHECKOUT_DIFF_SCRIPT,
  checkoutDiffEnv,
} from "@repo/agent-runner/checkout-diff";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Exit, Redacted } from "effect";
import { expect } from "vitest";
import { claimAgentCheckout, cloneAgentRepository } from "./coder-host/checkout.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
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

async function gitEnvironment(root: string) {
  const global = join(root, "global.gitconfig");
  const remote = join(root, "upstream");
  await writeFile(
    global,
    `[url "file://${remote}"]\n\tinsteadOf = https://github.com/${REPOSITORY}.git\n`,
  );

  return {
    PATH: process.env.PATH ?? "",
    GIT_CONFIG_GLOBAL: global,
    GIT_CONFIG_SYSTEM: "/dev/null",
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
    run: (options) => {
      const ran = spawnSync("bash", ["-c", options.command], {
        cwd: root,
        env: { ...env, ...options.env },
        encoding: "utf8",
      });

      return Promise.resolve({
        exitCode: ran.status ?? 1,
        stdout: ran.stdout ?? "",
        stderr: ran.stderr ?? "",
      });
    },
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
      const env = yield* Effect.promise(() => gitEnvironment(root));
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

it.effect(
  "cloning an agent whose start branch was deleted on origin falls back to the repository's default branch",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));
      yield* Effect.promise(() => upstream(root, env));

      yield* cloneAgentRepository(
        { repository: REPOSITORY, startBranch: "agent/merged-base" },
        localSandbox(root, env),
        {
          fullName: REPOSITORY,
          defaultBranch: "main",
          bearer: { token: Redacted.make("token") },
          access: { kind: "app" },
        },
      );

      const checkout = join(root, "repository");

      const branch = yield* Effect.promise(() =>
        git(checkout, env, "rev-parse", "--abbrev-ref", "HEAD"),
      );

      expect(branch).toBe("main");
    }),
);

it.effect(
  "claiming a workspace checkout whose start branch was deleted on origin falls back to the default branch",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));
      const remote = yield* Effect.promise(() => upstream(root, env));
      const seeded = join(root, "acme-relay");
      yield* Effect.promise(() => git(root, env, "clone", "--quiet", remote, seeded));

      yield* claimAgentCheckout(
        { repository: REPOSITORY, startBranch: "agent/merged-base" },
        localSandbox(root, env),
        {
          fullName: REPOSITORY,
          defaultBranch: "main",
          bearer: { token: Redacted.make("token") },
          access: { kind: "app" },
        },
        "acme-relay",
      );

      const checkout = join(root, "repository");

      const branch = yield* Effect.promise(() =>
        git(checkout, env, "rev-parse", "--abbrev-ref", "HEAD"),
      );

      expect(branch).toBe("main");
    }),
);

it.effect(
  "claiming a workspace checkout onto a pull request's branch brings the default branch up to origin's, so the branch's diff lists only its own files",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));
      const remote = yield* Effect.promise(() => upstream(root, env));
      yield* Effect.promise(async () => {
        await git(remote, env, "branch", "--move", "main", "trunk");
        await git(root, env, "clone", "--quiet", "--single-branch", remote, "acme-relay");
        await writeFile(join(remote, "landed.txt"), "on trunk\n");
        await git(remote, env, "add", "-A");
        await git(remote, env, "commit", "--quiet", "-m", "landed on trunk");
        await git(remote, env, "checkout", "--quiet", "-b", "feat/relay");
        await writeFile(join(remote, "mine.txt"), "the pull request's own\n");
        await git(remote, env, "add", "-A");
        await git(remote, env, "commit", "--quiet", "-m", "the pull request's change");
      });

      yield* claimAgentCheckout(
        { repository: REPOSITORY, startBranch: "feat/relay" },
        localSandbox(root, env),
        {
          fullName: REPOSITORY,
          defaultBranch: "trunk",
          bearer: { token: Redacted.make("token") },
          access: { kind: "app" },
        },
        "acme-relay",
      );

      const checkout = join(root, "repository");

      const read = (...args: string[]) => Effect.promise(() => git(checkout, env, ...args));

      expect({
        branch: yield* read("rev-parse", "--abbrev-ref", "HEAD"),
        sinceLocal: yield* read("diff", "--name-only", "trunk..HEAD"),
        sinceOrigin: yield* read("diff", "--name-only", "origin/trunk..HEAD"),
      }).toEqual({ branch: "feat/relay", sinceLocal: "mine.txt", sinceOrigin: "mine.txt" });
    }),
);

it.effect(
  "cloning an agent does not fall back to the default branch when origin itself cannot be reached",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));
      const calls: string[] = [];
      const sandbox = localSandbox(root, env);

      const exit = yield* Effect.exit(
        cloneAgentRepository(
          { repository: REPOSITORY, startBranch: "agent/merged-base" },
          {
            run: (options) => {
              calls.push(options.env?.[REPOSITORY_SANDBOX_CONTRACT.VARIABLE.BRANCH] ?? "");

              return sandbox.run(options);
            },
          },
          {
            fullName: REPOSITORY,
            defaultBranch: "main",
            bearer: { token: Redacted.make("token") },
            access: { kind: "app" },
          },
        ),
      );

      expect(Exit.isFailure(exit)).toBe(true);
      expect(calls).toEqual(["agent/merged-base"]);
    }),
);

it.effect(
  "cloning into the empty working folder a runner already stands in fills that same folder rather than replacing it",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));
      yield* Effect.promise(() => upstream(root, env));
      const checkout = join(root, "repository");
      yield* Effect.promise(() => mkdir(checkout));
      const before = yield* Effect.promise(() => stat(checkout));

      yield* cloneRepository(
        localSandbox(root, env),
        { fullName: REPOSITORY, defaultBranch: "main" },
        Redacted.make("token"),
      );

      const after = yield* Effect.promise(() => stat(checkout));

      expect({
        sameFolder: after.ino === before.ino,
        readme: yield* Effect.promise(() => readFile(join(checkout, "README.md"), "utf8")),
        status: yield* Effect.promise(() => git(checkout, env, "status", "--porcelain")),
      }).toEqual({ sameFolder: true, readme: "relay\n", status: "" });
    }),
);
