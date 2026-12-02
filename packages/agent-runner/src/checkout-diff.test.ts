import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "vitest";
import {
  CHECKOUT_DIFF_FORMAT,
  CHECKOUT_DIFF_SCRIPT,
  type CheckoutDiffFormat,
  checkoutDiffEnv,
  turnFilesSummary,
} from "./checkout-diff.js";

const GIT_ENV = {
  ...(process.env.PATH === undefined ? undefined : { PATH: process.env.PATH }),
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

const UPSTREAM_COMMITTER = {
  GIT_AUTHOR_NAME: "Teammate",
  GIT_AUTHOR_EMAIL: "teammate@example.invalid",
  GIT_COMMITTER_NAME: "Teammate",
  GIT_COMMITTER_EMAIL: "teammate@example.invalid",
};

const made: string[] = [];

afterEach(() => {
  for (const cwd of made.splice(0)) rmSync(cwd, { recursive: true });
});

function git(cwd: string, ...args: string[]): string {
  return gitAs(cwd, {}, ...args);
}

function gitAs(cwd: string, as: Readonly<Record<string, string>>, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...GIT_ENV, ...as } }).trim();
}

function numbered(count: number, at?: { readonly line: number; readonly words: string }): string {
  return Array.from({ length: count }, (_, index) =>
    index + 1 === at?.line ? at.words : String(index + 1),
  ).join("\n");
}

function turnAcrossAMerge(upstreamAdds?: string) {
  const cwd = mkdtempSync(join(tmpdir(), "checkout-diff-"));
  made.push(cwd);
  const write = (path: string, words: string) => writeFileSync(join(cwd, path), `${words}\n`);
  git(cwd, "init", "--quiet", "--initial-branch=main");

  for (const path of ["agent.txt", "upstream.txt"]) write(path, numbered(10));
  write("shared.txt", numbered(40));
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", "first");
  git(cwd, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(cwd, "checkout", "--quiet", "-b", "upstream");
  write("upstream.txt", numbered(10, { line: 2, words: "from upstream" }));
  write("shared.txt", numbered(40, { line: 38, words: "from upstream" }));

  if (upstreamAdds !== undefined) {
    mkdirSync(dirname(join(cwd, upstreamAdds)), { recursive: true });
    write(upstreamAdds, "from upstream");
    git(cwd, "--literal-pathspecs", "add", "--", upstreamAdds);
  }

  gitAs(cwd, UPSTREAM_COMMITTER, "commit", "--quiet", "-am", "upstream");
  git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(cwd, "checkout", "--quiet", "-b", "agent", "main");
  const tree = git(cwd, "write-tree");
  const from = git(cwd, "commit-tree", tree, "-p", "HEAD", "-m", "The checkout before a turn");
  git(cwd, "merge", "--quiet", "--no-edit", "refs/remotes/origin/main");
  write("agent.txt", numbered(10, { line: 3, words: "the agent's three" }));
  write(
    "shared.txt",
    numbered(40, { line: 2, words: "the agent's two" }).replace("\n38\n", "\nfrom upstream\n"),
  );

  return turnDiff(cwd, from);
}

function turnDiff(cwd: string, from: string) {
  const format: CheckoutDiffFormat = CHECKOUT_DIFF_FORMAT.NUMSTAT;

  const output = execFileSync("sh", ["-c", CHECKOUT_DIFF_SCRIPT], {
    cwd,
    encoding: "utf8",
    env: { ...GIT_ENV, ...checkoutDiffEnv({ from, to: null }, format) },
  });

  return output
    .split("\0")
    .filter((field) => field !== "")
    .map((field) => {
      const [added, , ...path] = field.split("\t");

      return [path.join("\t"), Number(added)] as const;
    });
}

test("the script's variables carry the two commits, the second empty for the working tree, and the patch unless the counts are asked", () => {
  assert.deepEqual(checkoutDiffEnv({ from: "abc", to: "def" }), {
    APP_DIFF_FROM: "abc",
    APP_DIFF_TO: "def",
    APP_DIFF_FORMAT: "patch",
  });
  assert.deepEqual(checkoutDiffEnv({ from: "abc", to: null }, CHECKOUT_DIFF_FORMAT.NUMSTAT), {
    APP_DIFF_FROM: "abc",
    APP_DIFF_TO: "",
    APP_DIFF_FORMAT: "numstat",
  });
});

test("a turn's counts total its files, a rename counted once and a binary file counting no lines, and the lines added and removed over all of them", () => {
  const counts = [
    "3\t1\tsrc/kept.ts",
    "2\t0\tdocs/a\tb.md",
    "0\t0\t",
    "src/old.ts",
    "src/new.ts",
    "-\t-\tlogo.png",
    ...Array.from({ length: 60 }, (_, index) => `1\t0\tmany/${index}.txt`),
    "",
  ].join("\0");

  assert.deepEqual(turnFilesSummary(counts), { total: 64, additions: 65, deletions: 1 });
  assert.equal(turnFilesSummary(""), undefined);
});

test("a turn that merged its upstream in names only the agent's own files, leaving out every file the merge changed, one the agent changed too among them", () => {
  assert.deepEqual(turnAcrossAMerge(), [["agent.txt", 1]]);
});

test("a file upstream added whose name reads as a pathspec is left out by its name alone, the agent's own file kept", () => {
  assert.deepEqual(turnAcrossAMerge(":/agent.txt"), [["agent.txt", 1]]);
});

test("a commit the turn made that reached upstream, as an agent's push to the default branch does, stays the turn's", () => {
  const cwd = mkdtempSync(join(tmpdir(), "checkout-diff-"));
  made.push(cwd);
  git(cwd, "init", "--quiet", "--initial-branch=main");
  writeFileSync(join(cwd, "agent.txt"), `${numbered(10)}\n`);
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", "first");
  git(cwd, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD");
  const tree = git(cwd, "write-tree");
  const from = git(cwd, "commit-tree", tree, "-p", "HEAD", "-m", "The checkout before a turn");
  writeFileSync(
    join(cwd, "agent.txt"),
    `${numbered(10, { line: 3, words: "the agent's three" })}\n`,
  );
  git(cwd, "commit", "--quiet", "-am", "the turn's work");
  git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD");

  assert.deepEqual(turnDiff(cwd, from), [["agent.txt", 1]]);
});
