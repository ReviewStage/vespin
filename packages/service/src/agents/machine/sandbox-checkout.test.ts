import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, it } from "vitest";
import { SAFE_DIRECTORY_DECLARED } from "./sandbox-checkout.js";

const run = promisify(execFile);

const WORLD_READABLE = 0o004;

it("declares every folder safe in a system git config other users can read, whatever root's umask", async (t) => {
  const root = await temporaryDirectory(t, "system-gitconfig-");
  const system = join(root, "gitconfig");
  const env = { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_SYSTEM: system };

  await run("bash", ["-c", `umask 077\n${SAFE_DIRECTORY_DECLARED}`], { env });
  await run("bash", ["-c", `umask 077\n${SAFE_DIRECTORY_DECLARED}`], { env });

  const declared = await run("git", ["config", "--system", "--get-all", "safe.directory"], { env });

  expect(declared.stdout.split("\n").filter(Boolean)).toEqual(["*"]);
  expect((await stat(system)).mode & WORLD_READABLE).toBe(WORLD_READABLE);
});
