import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryDirectory } from "@repo/runtime/testing";
import { test } from "vitest";
import { CHECKOUT_RESTORE_SCRIPT, checkoutRestoreEnv } from "./checkout-restore.js";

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

test(
  "a restore on a detached HEAD keeps the agent's commit and puts its files back",
  async (t) => {
    const checkout = await temporaryDirectory(t, "checkout-restore-");
    const file = path.join(checkout, "notes.txt");
    git(checkout, ["init", "--quiet", "--initial-branch=main"]);
    writeFileSync(file, "before the turn\n");
    git(checkout, ["add", "--all"]);
    git(checkout, ["commit", "--quiet", "-m", "before"]);
    git(checkout, ["checkout", "--quiet", "--detach"]);
    const head = git(checkout, ["rev-parse", "HEAD"]);
    const snapshot = git(checkout, ["commit-tree", `${head}^{tree}`, "-p", head, "-m", "snapshot"]);
    writeFileSync(file, "the agent's turn\n");
    git(checkout, ["commit", "--quiet", "--all", "-m", "the agent's commit"]);
    const agentCommit = git(checkout, ["rev-parse", "HEAD"]);

    const restored = spawnSync("/bin/sh", ["-c", CHECKOUT_RESTORE_SCRIPT], {
      cwd: checkout,
      env: { ...GIT_ENVIRONMENT, ...checkoutRestoreEnv({ commit: snapshot, head, branch: null }) },
    });

    assert.equal(restored.status, 0);
    assert.equal(git(checkout, ["rev-parse", "HEAD"]), agentCommit);
    assert.equal(readFileSync(file, "utf8"), "before the turn\n");
  },
  GIT_DEADLINE,
);
