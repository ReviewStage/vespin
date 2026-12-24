import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryDirectory } from "@repo/runtime/testing";
import { test } from "vitest";
import { CHECKOUT_BRANCH_EXIT, CHECKOUT_BRANCH_FUNCTIONS } from "./checkout-branch.js";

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

function onBranch(checkout: string, ...branches: readonly string[]): number | null {
  const script = `${CHECKOUT_BRANCH_FUNCTIONS}\non_branch "$@"`;

  return spawnSync("/bin/bash", ["-c", script, "on-branch", ...branches], {
    cwd: checkout,
    env: GIT_ENVIRONMENT,
  }).status;
}

async function originAndCheckout(t: Parameters<typeof temporaryDirectory>[0], empty: boolean) {
  const scratch = await temporaryDirectory(t, "checkout-branch-");
  const origin = path.join(scratch, "origin");
  mkdirSync(origin);
  git(origin, ["init", "--quiet", "--initial-branch=trunk"]);

  if (!empty) {
    writeFileSync(path.join(origin, "README.md"), "trunk\n");
    git(origin, ["add", "--all"]);
    git(origin, ["commit", "--quiet", "-m", "trunk"]);
  }

  const checkout = path.join(scratch, "repository");
  mkdirSync(checkout);
  git(checkout, ["init", "--quiet"]);
  git(checkout, ["remote", "add", "origin", origin]);

  return { origin, checkout };
}

test(
  "a checkout goes onto the branch as origin holds it, tracking origin's",
  async (t) => {
    const { origin, checkout } = await originAndCheckout(t, false);

    assert.equal(onBranch(checkout, "trunk"), 0);

    assert.equal(git(checkout, ["symbolic-ref", "HEAD"]), "refs/heads/trunk");
    assert.equal(git(checkout, ["rev-parse", "HEAD"]), git(origin, ["rev-parse", "trunk"]));
    assert.equal(git(checkout, ["rev-parse", "--abbrev-ref", "@{upstream}"]), "origin/trunk");
  },
  GIT_DEADLINE,
);

test(
  "a checkout still goes onto the branch when origin no longer holds the default branch named",
  async (t) => {
    const { origin, checkout } = await originAndCheckout(t, false);

    assert.equal(onBranch(checkout, "trunk", "gone"), 0);

    assert.equal(git(checkout, ["rev-parse", "HEAD"]), git(origin, ["rev-parse", "trunk"]));
  },
  GIT_DEADLINE,
);

test(
  "an empty repository's checkout sits on the branch unborn, and its first commit lands on it",
  async (t) => {
    const { checkout } = await originAndCheckout(t, true);

    assert.equal(onBranch(checkout, "main", "trunk"), 0);
    git(checkout, ["commit", "--quiet", "--allow-empty", "-m", "first"]);

    assert.equal(git(checkout, ["symbolic-ref", "HEAD"]), "refs/heads/main");
    assert.equal(git(checkout, ["log", "--format=%s", "main"]), "first");
  },
  GIT_DEADLINE,
);

test(
  "a branch origin does not hold, in a repository that has history, is refused",
  async (t) => {
    const { checkout } = await originAndCheckout(t, false);

    assert.equal(onBranch(checkout, "gone"), CHECKOUT_BRANCH_EXIT.MISSING);
    assert.throws(() => git(checkout, ["rev-parse", "--verify", "--quiet", "HEAD"]));
  },
  GIT_DEADLINE,
);
