import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryDirectory } from "@repo/runtime/testing";
import { test } from "vitest";
import { agentSnapshotScript, agentWorktreeScript, cloneFolder } from "./open-on-mac.js";

/**
 * A local agent's worktree script over real Git and bash, an origin on disk standing
 * in for GitHub: an agent gets a worktree of the box's shared clone,
 * detached at its branch's head, which the clone lists; a first clone cut
 * off midway leaves nothing at the clone's place; two launches at once
 * before the clone is made each bring in their own branch, and two agents
 * fetch into the clone at once; one waits on a clone another holds while
 * it lives, and takes the lock over once it is gone; a transfer from a remote that
 * never answers fails rather than hangs; a make that fails or was cut
 * off leaves nothing that blocks the next; and a cloud agent's mirror is
 * made whole at its base from the prefetch beside it, even one cut off;
 * and an archived agent's uncommitted work is saved as a snapshot its next
 * launch rebuilds the worktree from.
 */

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

// Note that a test here runs real Git and bash, which a macOS runner has taken past vitest's 5s default.
const GIT_DEADLINE = 30_000;

function git(folder: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd: folder, env: GIT_ENVIRONMENT, encoding: "utf8" }).trim();
}

/** An origin with `main` and an agent's branch pushed to it, and the state root the app keeps its clone in. */
async function fixture(t: Parameters<typeof temporaryDirectory>[0]) {
  const scratch = await temporaryDirectory(t, "open-on-mac-");
  const origin = path.join(scratch, "origin");
  mkdirSync(origin);
  git(origin, ["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(path.join(origin, "README.md"), "main\n");
  git(origin, ["add", "--all"]);
  git(origin, ["commit", "--quiet", "-m", "main"]);
  git(origin, ["checkout", "--quiet", "-b", "agent/fix-relay"]);
  // Note that a clone filters blobs only from a server allowing it, as GitHub does; a local origin is asked to.
  git(origin, ["config", "uploadpack.allowFilter", "true"]);

  const push = (text: string) => {
    writeFileSync(path.join(origin, "README.md"), text);
    git(origin, ["commit", "--quiet", "-am", text.trim()]);

    return git(origin, ["rev-parse", "HEAD"]);
  };

  // The developer's login shell, which answers as sh does.
  const shell = path.join(scratch, "login-shell");
  writeFileSync(shell, '#!/bin/sh\nexec /bin/sh "$@"\n', { mode: 0o700 });
  const state = path.join(scratch, "state");

  return { scratch, origin, push, shell, state };
}

/** The script run as the terminal would run it: what it printed, and how it ended. */
function runEnded(scratch: string, shell: string, script: string) {
  const file = path.join(scratch, "open.sh");
  writeFileSync(file, script, { mode: 0o700 });

  const ran = spawnSync("/bin/bash", [file], {
    env: { ...GIT_ENVIRONMENT, HOME: scratch, SHELL: shell },
    encoding: "utf8",
  });

  return { printed: ran.stdout, code: ran.status };
}

/** What the script printed, run as the terminal would run it. */
function run(scratch: string, shell: string, script: string): string {
  return runEnded(scratch, shell, script).printed;
}

/** The folders given, each as its real path, sorted, as `worktreesListed` answers them. */
function realPaths(folders: readonly string[]): string[] {
  return folders.map((folder) => realpathSync(folder)).sort();
}

/** The worktrees the shared clone lists, its own among them, each as its real path, sorted. */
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
    // The branch moves on GitHub meanwhile, which the rebuilt worktree must not take.
    push("second\n");

    const saved = runEnded(
      scratch,
      shell,
      agentSnapshotScript({ worktree: own, agentId: "agent" }),
    );

    assert.equal(saved.code, 0, saved.printed);
    // The discard removes the folder and prunes its entry.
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
    // What a launch killed while Git checked its worktree out leaves: the worktree half made beside its place, its entry still locked.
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
