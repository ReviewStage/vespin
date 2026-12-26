import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryDirectory } from "@repo/runtime/testing";
import { test } from "vitest";
import {
  CHECKOUT_IDENTITY_EXIT,
  CHECKOUT_IDENTITY_KEPT_SCRIPT,
  CHECKOUT_IDENTITY_SCRIPT,
  type CheckoutIdentity,
  checkoutIdentityEnv,
  SANDBOX_IDENTITY_SCRIPT,
} from "./checkout-identity.js";

const GIT_ENVIRONMENT = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
};

const SEEDED_BY = {
  GIT_AUTHOR_NAME: "Seed",
  GIT_AUTHOR_EMAIL: "seed@app.test",
  GIT_COMMITTER_NAME: "Seed",
  GIT_COMMITTER_EMAIL: "seed@app.test",
};

const ADA = { name: "Ada Lovelace", email: "7001+ada@users.noreply.github.com" };
const GRACE = { name: "Grace Hopper", email: "7002+grace@users.noreply.github.com" };
const BOT = { name: "vespin-agent[bot]", email: "9+vespin-agent[bot]@users.noreply.github.com" };

const GIT_DEADLINE = 30_000;

function git(folder: string, args: readonly string[], extra: Record<string, string> = {}) {
  return execFileSync("git", args, {
    cwd: folder,
    env: { ...GIT_ENVIRONMENT, ...extra },
    encoding: "utf8",
  }).trim();
}

function ran(checkout: string, script: string, identity?: CheckoutIdentity): number | null {
  const env = { ...GIT_ENVIRONMENT, ...(identity && checkoutIdentityEnv(identity)) };

  return spawnSync("/bin/bash", ["-c", script], { cwd: checkout, env }).status;
}

function authorOf(checkout: string): string {
  git(checkout, ["commit", "--quiet", "--allow-empty", "-m", "work"]);

  return git(checkout, ["log", "-1", "--format=%an <%ae>"]);
}

function named(identity: CheckoutIdentity): string {
  return `${identity.name} <${identity.email}>`;
}

async function sharedClone(t: Parameters<typeof temporaryDirectory>[0]) {
  const scratch = await temporaryDirectory(t, "checkout-identity-");
  const origin = path.join(scratch, "origin");
  mkdirSync(origin);
  git(origin, ["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(path.join(origin, "README.md"), "main\n");
  git(origin, ["add", "--all"]);
  git(origin, ["commit", "--quiet", "-m", "main"], SEEDED_BY);
  const clone = path.join(scratch, "clone");
  git(scratch, ["clone", "--quiet", "--no-checkout", origin, clone]);

  const worktree = (name: string) => {
    const folder = path.join(scratch, "agents", name, "repository");
    git(clone, ["worktree", "add", "--quiet", "--detach", folder, "origin/main"]);

    return folder;
  };

  return { scratch, origin, clone, worktree };
}

test(
  "two agents' worktrees of one shared clone each keep the identity their checkout was made with, whatever a later launch hands",
  async (t) => {
    const { clone, worktree } = await sharedClone(t);
    const first = worktree("first");
    const second = worktree("second");

    assert.equal(ran(first, CHECKOUT_IDENTITY_KEPT_SCRIPT, ADA), 0);
    assert.equal(ran(second, CHECKOUT_IDENTITY_KEPT_SCRIPT, GRACE), 0);
    assert.equal(ran(first, CHECKOUT_IDENTITY_KEPT_SCRIPT, BOT), 0);
    assert.equal(ran(second, CHECKOUT_IDENTITY_KEPT_SCRIPT), 0);

    assert.equal(authorOf(first), named(ADA));
    assert.equal(authorOf(second), named(GRACE));
    assert.throws(() => git(clone, ["config", "--local", "--get", "user.email"]));
  },
  GIT_DEADLINE,
);

test(
  "a worktree that holds no whole identity, handed none, is refused, and nothing is set",
  async (t) => {
    const { worktree } = await sharedClone(t);
    const fresh = worktree("fresh");
    const halfway = worktree("halfway");
    const blank = worktree("blank");
    assert.equal(ran(halfway, CHECKOUT_IDENTITY_KEPT_SCRIPT, ADA), 0);
    git(halfway, ["config", "--worktree", "--unset", "user.name"]);
    assert.equal(ran(blank, CHECKOUT_IDENTITY_KEPT_SCRIPT, ADA), 0);
    git(blank, ["config", "--worktree", "user.name", ""]);

    assert.equal(ran(fresh, CHECKOUT_IDENTITY_KEPT_SCRIPT), CHECKOUT_IDENTITY_EXIT.UNSET);
    assert.equal(ran(halfway, CHECKOUT_IDENTITY_KEPT_SCRIPT), CHECKOUT_IDENTITY_EXIT.UNSET);
    assert.equal(ran(blank, CHECKOUT_IDENTITY_KEPT_SCRIPT), CHECKOUT_IDENTITY_EXIT.UNSET);
    assert.throws(() => git(fresh, ["config", "--get", "user.email"]));
  },
  GIT_DEADLINE,
);

test(
  "an agent's launch sets its identity while another launch on the same clone holds the clone's config lock",
  async (t) => {
    const { clone, worktree } = await sharedClone(t);
    const first = worktree("first");
    const second = worktree("second");
    assert.equal(ran(first, CHECKOUT_IDENTITY_KEPT_SCRIPT, ADA), 0);
    writeFileSync(path.join(clone, ".git", "config.lock"), "");

    assert.equal(ran(second, CHECKOUT_IDENTITY_KEPT_SCRIPT, GRACE), 0);
    assert.equal(authorOf(second), named(GRACE));
  },
  GIT_DEADLINE,
);

test(
  "a plain clone's identity is set over the one it held, in its own .git/config, where a cloud relaunch reads it",
  async (t) => {
    const { scratch, origin } = await sharedClone(t);
    const checkout = path.join(scratch, "repository");
    git(scratch, ["clone", "--quiet", origin, checkout]);

    assert.equal(ran(checkout, CHECKOUT_IDENTITY_SCRIPT, ADA), 0);
    assert.equal(ran(checkout, CHECKOUT_IDENTITY_SCRIPT, BOT), 0);

    assert.equal(
      git(checkout, ["config", "--file", path.join(".git", "config"), "--get", "user.email"]),
      BOT.email,
    );
    assert.equal(authorOf(checkout), named(BOT));
  },
  GIT_DEADLINE,
);

test("a sandbox's identity is on a commit in every repository in it", {
  timeout: GIT_DEADLINE,
}, async (t) => {
  const scratch = await temporaryDirectory(t, "sandbox-identity-");
  const env = { GIT_CONFIG_GLOBAL: path.join(scratch, "gitconfig") };
  execFileSync("/bin/bash", ["-c", SANDBOX_IDENTITY_SCRIPT], {
    cwd: scratch,
    env: { ...GIT_ENVIRONMENT, ...env, ...checkoutIdentityEnv(ADA) },
  });

  const authors = ["relay", "api"].map((name) => {
    const folder = path.join(scratch, name);
    git(scratch, ["init", "--quiet", folder], env);
    git(folder, ["commit", "--quiet", "--allow-empty", "-m", "work"], env);

    return git(folder, ["log", "-1", "--format=%an <%ae>"], env);
  });

  assert.deepEqual(authors, [named(ADA), named(ADA)]);
});
