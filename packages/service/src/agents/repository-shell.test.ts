import { execFile, spawnSync } from "node:child_process";
import { lstat, mkdir, readFile, readlink, stat, writeFile } from "node:fs/promises";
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
import { agentBootCheckout, cloneAgentRepository } from "./coder-host/checkout.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import {
  bootCheckoutScript,
  CHECKOUT_FELL_BACK,
  CHECKOUT_SOURCE,
  type CheckoutSource,
  cloneRepository,
  type RepositorySandbox,
} from "./repository-shell.js";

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

const SEEDED = {
  kind: CHECKOUT_SOURCE.WORKSPACE,
  folder: "acme-relay",
  heldAt: "acme-relay",
} as const satisfies CheckoutSource;

const IN_PLACE = {
  kind: CHECKOUT_SOURCE.WORKSPACE,
  folder: "acme/relay",
  heldAt: "acme/relay",
} as const satisfies CheckoutSource;

const bootCheckedOut = (
  root: string,
  env: Readonly<Record<string, string>>,
  startBranch: string,
  defaultBranch: string,
  source: CheckoutSource,
  cwd: string | null = null,
) =>
  Effect.promise(async () =>
    localSandbox(root, env).run({
      command: bootCheckoutScript(
        agentBootCheckout(
          { repository: REPOSITORY, startBranch, cwd },
          { fullName: REPOSITORY, defaultBranch },
          TEAMMATE,
          source,
        ),
      ),
    }),
  );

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
        { fullName: REPOSITORY, defaultBranch: "main", folder: "/workspace/repository" },
        { token: Redacted.make("token"), fullName: REPOSITORY, access: { kind: "app" } },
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
        { repository: REPOSITORY, startBranch: "agent/merged-base", cwd: null },
        localSandbox(root, env),
        {
          fullName: REPOSITORY,
          defaultBranch: "main",
        },
        { token: Redacted.make("token"), fullName: REPOSITORY, access: { kind: "app" } },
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

      yield* bootCheckedOut(root, env, "agent/merged-base", "main", SEEDED);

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

      yield* bootCheckedOut(root, env, "feat/relay", "trunk", SEEDED);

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
          { repository: REPOSITORY, startBranch: "agent/merged-base", cwd: null },
          {
            run: (options) => {
              calls.push(options.env?.[REPOSITORY_SANDBOX_CONTRACT.VARIABLE.BRANCH] ?? "");

              return sandbox.run(options);
            },
          },
          {
            fullName: REPOSITORY,
            defaultBranch: "main",
          },
          { token: Redacted.make("token"), fullName: REPOSITORY, access: { kind: "app" } },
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
        { fullName: REPOSITORY, defaultBranch: "main", folder: "/workspace/repository" },
        { token: Redacted.make("token"), fullName: REPOSITORY, access: { kind: "app" } },
      );

      const after = yield* Effect.promise(() => stat(checkout));

      expect({
        sameFolder: after.ino === before.ino,
        readme: yield* Effect.promise(() => readFile(join(checkout, "README.md"), "utf8")),
        status: yield* Effect.promise(() => git(checkout, env, "status", "--porcelain")),
      }).toEqual({ sameFolder: true, readme: "relay\n", status: "" });
    }),
);

it.effect.each([
  { name: "a new box with no seed", source: { kind: CHECKOUT_SOURCE.ORIGIN }, seed: undefined },
  {
    name: "a snapshot without a checkout",
    source: { kind: CHECKOUT_SOURCE.SNAPSHOT },
    seed: undefined,
  },
  { name: "a seed that lacks the repository", source: SEEDED, seed: undefined },
  { name: "a seed that holds the repository", source: SEEDED, seed: "acme-relay" },
  {
    name: "a seed mounted beside the workspace",
    source: { ...SEEDED, heldAt: "seed/acme-relay" },
    seed: "seed/acme-relay",
  },
])(
  "$name boots with its checkout on the start branch, handed its identity",
  ({ source, seed }, t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));
      const remote = yield* Effect.promise(() => upstream(root, env));
      yield* Effect.promise(async () => {
        await git(remote, env, "branch", "it's/mine");

        if (seed !== undefined) await git(root, env, "clone", "--quiet", remote, join(root, seed));
      });

      const ran = yield* bootCheckedOut(root, env, "it's/mine", "main", source);
      const checkout = join(root, "repository");
      const read = (...args: string[]) => Effect.promise(() => git(checkout, env, ...args));

      expect({
        exitCode: ran.exitCode,
        fellBack: ran.stdout.includes(CHECKOUT_FELL_BACK),
        branch: yield* read("rev-parse", "--abbrev-ref", "HEAD"),
        email: yield* read("config", "--local", "user.email"),
        shared: yield* read("config", "--local", "core.sharedRepository"),
        linked: yield* Effect.promise(() =>
          readlink(join(root, "acme-relay")).catch(() => undefined),
        ),
      }).toEqual({
        exitCode: 0,
        fellBack: false,
        branch: "it's/mine",
        email: TEAMMATE.email,
        shared: "group",
        linked: source.kind === CHECKOUT_SOURCE.WORKSPACE ? "/workspace/repository" : undefined,
      });
    }),
);

it.effect.each([
  { name: "a new box with no seed", source: { kind: CHECKOUT_SOURCE.ORIGIN }, seed: undefined },
  { name: "a seed that lacks the repository", source: IN_PLACE, seed: undefined },
  { name: "a seed that holds the repository", source: IN_PLACE, seed: "acme/relay" },
  {
    name: "a seed mounted beside the workspace",
    source: { ...IN_PLACE, heldAt: "seed/acme/relay" },
    seed: "seed/acme/relay",
  },
])(
  "$name checks the start branch out in place at the repository's own folder, with no checkout at the old path",
  ({ source, seed }, t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));
      const remote = yield* Effect.promise(() => upstream(root, env));
      yield* Effect.promise(async () => {
        await git(remote, env, "branch", "feat/relay");

        if (seed !== undefined) await git(root, env, "clone", "--quiet", remote, join(root, seed));
      });
      const own = join(root, "acme", "relay");

      const seeded = yield* Effect.promise(() => stat(own).catch(() => undefined));
      const ran = yield* bootCheckedOut(root, env, "feat/relay", "main", source, "/workspace");
      const checkout = yield* Effect.promise(() => lstat(own));

      expect({
        exitCode: ran.exitCode,
        branch: yield* Effect.promise(() => git(own, env, "rev-parse", "--abbrev-ref", "HEAD")),
        folder: checkout.isDirectory(),
        moved: seeded !== undefined && seeded.ino !== checkout.ino,
        old: yield* Effect.promise(() =>
          lstat(join(root, "repository")).then(
            () => true,
            () => false,
          ),
        ),
      }).toEqual({ exitCode: 0, branch: "feat/relay", folder: true, moved: false, old: false });
    }),
);

it.effect(
  "a boot's checkout that cannot reach origin exits as git did, without falling back",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "repository-shell-"));
      const env = yield* Effect.promise(() => gitEnvironment(root));

      const ran = yield* bootCheckedOut(root, env, "agent/work", "main", {
        kind: CHECKOUT_SOURCE.ORIGIN,
      });

      expect(ran.exitCode).toBe(1);
      expect(ran.stdout).not.toContain(CHECKOUT_FELL_BACK);
      expect(ran.stderr).toContain("upstream");
    }),
);
