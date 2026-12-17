import { execFile, spawnSync } from "node:child_process";
import { chmod, mkdir, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { CommandAsk } from "@repo/sandbox";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, it } from "vitest";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  SAFE_DIRECTORY_DECLARED,
  WORKSPACE_OPENED_TO_AGENT,
  WORKSPACE_TO_AGENT,
} from "./sandbox-checkout.js";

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

const WORKSPACE = REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE;

const ROOT_HELD = 0o555;

const CHOWN_SHIM = ["#!/bin/sh", 'for last in "$@"; do :; done', 'chmod u+w -- "$last"'].join("\n");

async function bootedBox(root: string, options?: { readonly symlinkedWorkspace?: boolean }) {
  const workspace = join(root, "workspace");
  const target = options?.symlinkedWorkspace ? join(root, "data", "workspace") : workspace;
  const bin = join(root, "bin");
  await mkdir(join(target, ".agent", "docker"), { recursive: true });

  if (options?.symlinkedWorkspace) await symlink(target, workspace);
  await mkdir(bin);
  await writeFile(join(bin, "chown"), CHOWN_SHIM);
  await chmod(join(bin, "chown"), 0o755);
  await chmod(join(target, ".agent", "docker"), ROOT_HELD);
  await chmod(join(target, ".agent"), ROOT_HELD);

  const env = {
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    HOME: root,
    GIT_CONFIG_SYSTEM: join(root, "gitconfig"),
  };

  const ran = (script: string) =>
    spawnSync("bash", ["-c", script], { cwd: workspace, env, encoding: "utf8" }).status;

  return {
    handOver: (handover: CommandAsk) =>
      ran(String(handover.args.at(-1)).replaceAll(WORKSPACE, workspace)),
    asAgent: ran,
  };
}

for (const [name, handover] of [
  ["a new box's handover", WORKSPACE_TO_AGENT],
  ["a remade box's handover", WORKSPACE_OPENED_TO_AGENT],
] as const) {
  it(`${name} lets the agent record its checkout in a state folder root made at boot, leaving docker's data root's`, async (t) => {
    const box = await bootedBox(await temporaryDirectory(t, "handover-"));

    expect({
      handed: box.handOver(handover),
      recorded: box.asAgent("printf '%s' acme/relay > .agent/repository"),
      dockerData: box.asAgent(": > .agent/docker/written 2>/dev/null"),
    }).toEqual({ handed: 0, recorded: 0, dockerData: 1 });
  });

  it(`${name} hands over a symlinked workspace onto /data without disturbing docker's data root`, async (t) => {
    const box = await bootedBox(await temporaryDirectory(t, "handover-symlink-"), {
      symlinkedWorkspace: true,
    });

    expect({
      handed: box.handOver(handover),
      recorded: box.asAgent("printf '%s' acme/relay > .agent/repository"),
      dockerData: box.asAgent(": > .agent/docker/written 2>/dev/null"),
    }).toEqual({ handed: 0, recorded: 0, dockerData: 1 });
  });
}
