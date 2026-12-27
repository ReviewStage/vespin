import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryDirectory } from "@repo/runtime/testing";
import { test } from "vitest";
import {
  agentSnapshotScript,
  agentWorktreeScript,
  cloneFolder,
  mirrorPlatform,
  worktreesRoot,
} from "./open-on-mac.js";

const GIT_ENVIRONMENT = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@app.test",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@app.test",
};

const GIT_DEADLINE = 30_000;

function git(folder: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd: folder, env: GIT_ENVIRONMENT, encoding: "utf8" }).trim();
}

async function fixture(t: Parameters<typeof temporaryDirectory>[0]) {
  const scratch = await temporaryDirectory(t, "open-on-mac-");
  const origin = path.join(scratch, "origin");
  mkdirSync(origin);
  git(origin, ["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(path.join(origin, "README.md"), "main\n");
  git(origin, ["add", "--all"]);
  git(origin, ["commit", "--quiet", "-m", "main"]);
  git(origin, ["checkout", "--quiet", "-b", "agent/fix-relay"]);
  git(origin, ["config", "uploadpack.allowFilter", "true"]);

  const push = (text: string) => {
    writeFileSync(path.join(origin, "README.md"), text);
    git(origin, ["commit", "--quiet", "-am", text.trim()]);

    return git(origin, ["rev-parse", "HEAD"]);
  };

  const shell = path.join(scratch, "login-shell");
  writeFileSync(shell, '#!/bin/sh\nexec /bin/sh "$@"\n', { mode: 0o700 });
  const state = path.join(scratch, "state");

  return { scratch, origin, push, shell, state };
}

function runEnded(scratch: string, shell: string, script: string) {
  const file = path.join(scratch, "open.sh");
  writeFileSync(file, script, { mode: 0o700 });

  const ran = spawnSync("/bin/bash", [file], {
    env: { ...GIT_ENVIRONMENT, HOME: scratch, SHELL: shell },
    encoding: "utf8",
  });

  return { printed: ran.stdout, code: ran.status };
}

function run(scratch: string, shell: string, script: string): string {
  return runEnded(scratch, shell, script).printed;
}

function realPaths(folders: readonly string[]): string[] {
  return folders.map((folder) => realpathSync(folder)).sort();
}

function worktreesListed(clone: string): string[] {
  const listed = git(clone, ["worktree", "list", "--porcelain"])
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));

  return realPaths(listed);
}

test(
  "two local agents starting from one branch each get a worktree of their own at its head, and one already made keeps the agent's work",
  async (t) => {
    const { scratch, origin, push, shell, state } = await fixture(t);
    const head = push("first\n");
    const clone = cloneFolder(state, "acme/app");
    const agent = (name: string) => path.join(scratch, "agents", name, "repository");

    const script = (worktree: string) =>
      agentWorktreeScript({
        repository: "acme/app",
        clone,
        worktree,
        agentId: "agent",
        branch: "agent/fix-relay",
        remote: origin,
      });

    run(scratch, shell, script(agent("first")));
    run(scratch, shell, script(agent("second")));
    writeFileSync(path.join(agent("first"), "README.md"), "the agent's edit\n");
    push("second\n");
    run(scratch, shell, script(agent("first")));

    assert.equal(git(agent("second"), ["rev-parse", "HEAD"]), head);
    assert.equal(git(agent("first"), ["rev-parse", "HEAD"]), head);
    assert.equal(
      readFileSync(path.join(agent("first"), "README.md"), "utf8"),
      "the agent's edit\n",
    );
  },
  GIT_DEADLINE,
);

test(
  "an archived agent's uncommitted work is saved as a snapshot, and its next launch rebuilds the worktree from it",
  async (t) => {
    const { scratch, origin, push, shell, state } = await fixture(t);
    const head = push("first\n");
    const clone = cloneFolder(state, "acme/app");
    const folder = path.join(scratch, "agents", "agent");
    const own = path.join(folder, "repository");

    const launch = agentWorktreeScript({
      repository: "acme/app",
      clone,
      worktree: own,
      agentId: "agent",
      branch: "agent/fix-relay",
      remote: origin,
    });

    run(scratch, shell, launch);
    writeFileSync(path.join(own, "README.md"), "changed\n");
    writeFileSync(path.join(own, "notes.txt"), "new\n");
    push("second\n");

    const saved = runEnded(
      scratch,
      shell,
      agentSnapshotScript({ worktree: own, agentId: "agent" }),
    );

    assert.equal(saved.code, 0, saved.printed);
    rmSync(folder, { recursive: true, force: true });
    git(clone, ["worktree", "prune"]);
    run(scratch, shell, launch);

    assert.equal(git(own, ["rev-parse", "HEAD"]), head);
    assert.equal(readFileSync(path.join(own, "README.md"), "utf8"), "changed\n");
    assert.equal(readFileSync(path.join(own, "notes.txt"), "utf8"), "new\n");
    assert.equal(git(clone, ["for-each-ref", "refs/vespin/archive/"]), "");
  },
  GIT_DEADLINE,
);

test(
  "a make cut off midway leaves nothing the next launch trusts or is blocked by, its half-made worktree and locked entry taken over",
  async (t) => {
    const { scratch, origin, push, shell, state } = await fixture(t);
    const head = push("first\n");
    const clone = cloneFolder(state, "acme/app");
    const agent = (name: string) => path.join(scratch, "agents", name, "repository");

    const script = (name: string) =>
      agentWorktreeScript({
        repository: "acme/app",
        clone,
        worktree: agent(name),
        agentId: "agent",
        branch: "agent/fix-relay",
        remote: origin,
      });

    run(scratch, shell, script("other"));
    mkdirSync(path.dirname(agent("agent")), { recursive: true });
    git(clone, [
      "worktree",
      "add",
      "--quiet",
      "--lock",
      "--detach",
      `${agent("agent")}.making`,
      head,
    ]);
    rmSync(path.join(`${agent("agent")}.making`, "README.md"));

    run(scratch, shell, script("agent"));

    assert.equal(git(agent("agent"), ["rev-parse", "HEAD"]), head);
    assert.equal(git(agent("agent"), ["status", "--porcelain"]), "");
    assert.equal(existsSync(`${agent("agent")}.making`), false);
    assert.deepEqual(worktreesListed(clone), realPaths([clone, agent("other"), agent("agent")]));
    assert.doesNotMatch(git(clone, ["worktree", "list", "--porcelain"]), /^locked/mu);
  },
  GIT_DEADLINE,
);

test(
  "an agent starting from a branch in a clone made earlier sees origin's default branch as it stands now",
  async (t) => {
    const { scratch, origin, push, shell, state } = await fixture(t);
    git(origin, ["branch", "--move", "main", "trunk"]);
    git(origin, ["checkout", "--quiet", "trunk"]);
    const agent = (name: string) => path.join(scratch, "agents", name, "repository");

    const script = (name: string) =>
      agentWorktreeScript({
        repository: "acme/app",
        clone: cloneFolder(state, "acme/app"),
        worktree: agent(name),
        agentId: name,
        branch: "agent/fix-relay",
        remote: origin,
      });

    run(scratch, shell, script("first"));
    const landed = push("landed on trunk\n");
    run(scratch, shell, script("second"));

    assert.equal(git(agent("second"), ["rev-parse", "origin/trunk"]), landed);
  },
  GIT_DEADLINE,
);

test(
  "making one repository's mirror leaves a sibling whose name ends in .making alone",
  async (t) => {
    const { scratch, origin, push, shell } = await fixture(t);
    const base = push("first\n");
    const platform = mirrorPlatform(scratch);
    const mirrored = (name: string) => path.join(platform.folder, "agent/workspace/acme", name);

    for (const name of ["app.making", "app"]) {
      const repository = `acme/${name}`;
      git(scratch, ["clone", "--quiet", origin, cloneFolder(worktreesRoot(scratch), repository)]);
      const worktree = mirrored(name);
      const script = platform.worktreeScript({ repository, worktree, base, prefetched: false });
      assert.equal(runEnded(scratch, shell, script).code, 0);
    }

    assert.equal(git(mirrored("app.making"), ["rev-parse", "HEAD"]), base);
    assert.equal(git(mirrored("app"), ["rev-parse", "HEAD"]), base);
  },
  GIT_DEADLINE,
);

async function emptyOrigin(t: Parameters<typeof temporaryDirectory>[0], initial: string) {
  const scratch = await temporaryDirectory(t, "open-on-mac-empty-");
  const origin = path.join(scratch, "origin");
  mkdirSync(origin);
  git(origin, ["init", "--quiet", `--initial-branch=${initial}`]);
  const shell = path.join(scratch, "login-shell");
  writeFileSync(shell, '#!/bin/sh\nexec /bin/sh "$@"\n', { mode: 0o700 });
  const own = (agentId: string) => path.join(scratch, "agents", agentId, "repository");

  const launched = (agentId: string) =>
    runEnded(
      scratch,
      shell,
      agentWorktreeScript({
        repository: "acme/new",
        clone: cloneFolder(path.join(scratch, "state"), "acme/new"),
        worktree: own(agentId),
        agentId,
        branch: "main",
        remote: origin,
      }),
    );

  return { own, launched };
}

test(
  "a launch into an empty repository makes the agent's worktree on the branch named, unborn, its first commit the branch's first",
  async (t) => {
    const { own, launched } = await emptyOrigin(t, "trunk");

    const made = launched("agent");

    assert.equal(made.code, 0, made.printed);
    assert.equal(git(own("agent"), ["symbolic-ref", "HEAD"]), "refs/heads/main");
    assert.equal(git(own("agent"), ["status", "--porcelain"]), "");
    writeFileSync(path.join(own("agent"), "README.md"), "first\n");
    git(own("agent"), ["add", "--all"]);
    git(own("agent"), ["commit", "--quiet", "-m", "first"]);
    assert.equal(git(own("agent"), ["log", "--format=%s", "main"]), "first");
  },
  GIT_DEADLINE,
);

test.for([
  { initial: "main", clone: "names that branch" },
  { initial: "trunk", clone: "names another, unborn" },
])(
  "a second agent on an empty repository, whose first committed on the branch unpushed, starts detached at that commit with a clean checkout, where the clone's HEAD $clone",
  { timeout: GIT_DEADLINE },
  async ({ initial }, t) => {
    const { own, launched } = await emptyOrigin(t, initial);
    launched("first");
    writeFileSync(path.join(own("first"), "README.md"), "first\n");
    git(own("first"), ["add", "--all"]);
    git(own("first"), ["commit", "--quiet", "-m", "first"]);

    const second = launched("second");

    assert.equal(second.code, 0, second.printed);
    assert.equal(
      git(own("second"), ["rev-parse", "HEAD"]),
      git(own("first"), ["rev-parse", "HEAD"]),
    );
    assert.throws(() => git(own("second"), ["symbolic-ref", "--quiet", "HEAD"]));
    assert.equal(git(own("second"), ["status", "--porcelain"]), "");
  },
);
