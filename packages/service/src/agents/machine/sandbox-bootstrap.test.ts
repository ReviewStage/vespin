import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { temporaryDirectory } from "@repo/runtime/testing";
import { expect, it, type TestContext } from "vitest";
import {
  BOOT_STAGE,
  bootFailedOf,
  bootstrapFile,
  landedThenRoot,
  type StagedCommand,
} from "./sandbox-bootstrap.js";

const SUDO_SHIM = ["#!/bin/sh", '[ "$1" = -n ] && shift', '[ "$1" = -- ] && shift', 'exec "$@"'];

async function booted(
  t: TestContext,
  stages: (root: string) => readonly StagedCommand[],
  landing = ":",
) {
  const root = await realpath(await temporaryDirectory(t, "boot-"));
  const file = bootstrapFile(randomUUID(), stages(root));
  const folder = dirname(join(root, file.path));

  const script = new TextDecoder()
    .decode(file.contents)
    .replace(dirname(file.path), folder)
    .replace("cd /workspace ", `cd '${root}' `);

  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "bootstrap.sh"), script);
  await writeFile(join(root, "sudo"), SUDO_SHIM.join("\n"));
  await chmod(join(root, "sudo"), 0o755);

  const ask = landedThenRoot(landing, ["bash", join(folder, "bootstrap.sh")]);

  const ran = await new Promise<{ exitCode: number; stdout: string; stderr: string }>((settle) => {
    execFile(
      ask.command,
      [...ask.args],
      { env: { ...process.env, PATH: `${root}:${process.env.PATH ?? ""}` } },
      (failure, stdout, stderr) => settle({ exitCode: Number(failure?.code ?? 0), stdout, stderr }),
    );
  });

  return { ran, root, left: existsSync(folder) };
}

const said = (words: string, exit = 0) => ["bash", "-c", `echo ${words} >&2; exit ${exit}`];

it("runs every stage in order, times each, and leaves nothing of itself behind", async (t) => {
  const { ran, left } = await booted(t, () => [
    { stage: BOOT_STAGE.HANDOVER, command: said("handed") },
    { stage: BOOT_STAGE.CHECKOUT, command: ["bash", "-c", "echo it\\'s cloned; echo noise >&2"] },
    { stage: BOOT_STAGE.READY, command: said("readied") },
  ]);

  expect(ran.exitCode).toBe(0);
  expect(ran.stderr).toBe("handed\n");
  expect(ran.stdout).toMatch(
    /^it's cloned\n\nVESPIN_BOOT_MS handover=\d+ checkout=\d+ ready=\d+\n$/u,
  );
  expect(bootFailedOf(ran)).toBeUndefined();
  expect(left).toBe(false);
});

it("stops at the stage that fails, naming it with its own exit and words", async (t) => {
  const { ran, root, left } = await booted(t, (at) => [
    { stage: BOOT_STAGE.HANDOVER, command: said("handed") },
    { stage: BOOT_STAGE.CHECKOUT, command: said("refused", 42) },
    { stage: BOOT_STAGE.READY, command: ["touch", join(at, "readied")] },
  ]);

  expect(bootFailedOf(ran)).toEqual({ stage: BOOT_STAGE.CHECKOUT, exitCode: 42 });
  expect(ran.stderr).toBe("refused\n");
  expect(existsSync(join(root, "readied"))).toBe(false);
  expect(left).toBe(false);
});

it("runs no stage when the bundle does not land", async (t) => {
  const { ran, root } = await booted(
    t,
    (at) => [{ stage: BOOT_STAGE.READY, command: ["touch", join(at, "readied")] }],
    "echo no space left >&2; exit 2",
  );

  expect(ran).toEqual({ exitCode: 1, stdout: "", stderr: "no space left\n" });
  expect(existsSync(join(root, "readied"))).toBe(false);
});
