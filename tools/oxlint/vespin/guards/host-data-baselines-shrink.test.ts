import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { HOST_DATA_BASELINE, readHostDataBaseline } from "../shared/host-data-guard.ts";
import { hostDataBaselinesShrinkGuard } from "./host-data-baselines-shrink.ts";

const NAMES = Object.values(HOST_DATA_BASELINE);

const roots: string[] = [];

function git(root: string, ...args: readonly string[]): void {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: root,
    stdio: "pipe",
  });
}

function baseHolding(textOf: (name: (typeof NAMES)[number]) => string): string {
  const root = mkdtempSync(path.join(tmpdir(), "host-data-baselines-"));
  roots.push(root);
  const plugin = path.join(root, "tools/oxlint/vespin");
  mkdirSync(plugin, { recursive: true });
  for (const name of NAMES) writeFileSync(path.join(plugin, name), textOf(name));
  git(root, "init", "--quiet");
  git(root, "add", ".");
  git(root, "commit", "--quiet", "--no-gpg-sign", "-m", "base");
  vi.stubEnv("HOST_DATA_BASELINE_BASE", "HEAD");
  return root;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("passes baselines that hold what the base held", async () => {
  const root = baseHolding((name) => JSON.stringify(readHostDataBaseline(name)));
  expect(await hostDataBaselinesShrinkGuard.problems(root)).toEqual([]);
});

it("refuses every row the base did not hold, in each baseline", async () => {
  const root = baseHolding(() => "{}");
  const rows = NAMES.flatMap((name) => Object.keys(readHostDataBaseline(name)));
  expect(await hostDataBaselinesShrinkGuard.problems(root)).toHaveLength(rows.length);
});
