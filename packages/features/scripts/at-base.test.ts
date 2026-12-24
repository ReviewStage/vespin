import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryDirectory } from "@repo/runtime/testing";
import { Schema } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { atBase } from "./at-base.js";

const VARIABLE = "AT_BASE_TEST_BASE";
const UNKNOWN_COMMIT = "0123456789012345678901234567890123456789";
const namesSchema = Schema.Array(Schema.String);

const GIT_ENVIRONMENT = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@app.test",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@app.test",
};

async function committedBaseline(t: Parameters<typeof temporaryDirectory>[0]): Promise<string> {
  const root = await temporaryDirectory(t, "at-base-");

  const git = (...args: readonly string[]) =>
    execFileSync("git", args, { cwd: root, env: GIT_ENVIRONMENT });

  const scripts = path.join(root, "scripts");
  const file = path.join(scripts, "baseline.json");
  mkdirSync(scripts);
  writeFileSync(file, '["held"]');
  git("init", "--quiet");
  git("add", "--all");
  git("commit", "--quiet", "-m", "baseline");

  return file;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test("a baseline is read as the base commit holds it, and is absent where that commit has none", async (t) => {
  const file = await committedBaseline(t);
  writeFileSync(file, '["held","added"]');
  vi.stubEnv(VARIABLE, "HEAD");

  expect(atBase(VARIABLE, file, namesSchema)).toEqual(["held"]);
  expect(atBase(VARIABLE, path.join(path.dirname(file), "new.json"), namesSchema)).toBeUndefined();
});

test("a base commit the checkout does not hold fails the check rather than skipping it", async (t) => {
  const file = await committedBaseline(t);
  vi.stubEnv(VARIABLE, UNKNOWN_COMMIT);

  expect(() => atBase(VARIABLE, file, namesSchema)).toThrow(
    `${VARIABLE} names ${UNKNOWN_COMMIT}, which is no commit this checkout holds`,
  );
});
