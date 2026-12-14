import { execFile } from "node:child_process";
import { chmod, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, it } from "vitest";
import { SAFE_DIRECTORY_DECLARED } from "./sandbox-checkout.js";

const run = promisify(execFile);

const WORLD_READABLE = 0o004;

const OWNER_ONLY = 0o600;

async function declaredTwice(root: string, system: string) {
  const env = { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_SYSTEM: system };

  await run("bash", ["-c", `umask 077\n${SAFE_DIRECTORY_DECLARED}`], { env });
  await run("bash", ["-c", `umask 077\n${SAFE_DIRECTORY_DECLARED}`], { env });
  const declared = await run("git", ["config", "--system", "--get-all", "safe.directory"], { env });

  return {
    entries: declared.stdout.split("\n").filter(Boolean),
    readable: (await stat(system)).mode & WORLD_READABLE,
  };
}

it("declares every folder safe in a system git config other users can read, whatever root's umask", async (t) => {
  const root = await temporaryDirectory(t, "system-gitconfig-");
  const system = join(root, "gitconfig");

  expect(await declaredTwice(root, system)).toEqual({ entries: ["*"], readable: WORLD_READABLE });
});

it("opens a system git config a box's snapshot kept owner-only, without declaring it again", async (t) => {
  const root = await temporaryDirectory(t, "system-gitconfig-kept-");
  const system = join(root, "gitconfig");
  await writeFile(system, "[safe]\n\tdirectory = *\n");
  await chmod(system, OWNER_ONLY);

  expect(await declaredTwice(root, system)).toEqual({ entries: ["*"], readable: WORLD_READABLE });
});
