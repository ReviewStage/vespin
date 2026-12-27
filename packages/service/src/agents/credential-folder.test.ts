import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect } from "effect";
import { folderReadied } from "./credential-folder.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";

const NAME = "vespin-credential-folder";

const run = promisify(execFile);

const bootedMachine = async (root: string) => {
  const bin = join(root, "bin");
  const workspace = join(root, "workspace");
  const mounted = join(root, "mounted");
  const handed = join(root, "handed");

  for (const folder of [bin, workspace]) await mkdir(folder);
  await writeFile(handed, "");

  for (const [tool, script] of Object.entries({
    sudo: 'shift; exec "$@"',
    wc: "echo 1",
    mountpoint: `[ -e '${mounted}' ]`,
    mount: `: > '${mounted}'`,
    chown: `echo "$1 $2" >> '${handed}'`,
    grep: "exit 1",
    install: "exit 0",
    touch: "exit 0",
  })) {
    await writeFile(join(bin, tool), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }

  const here = (arg: string) =>
    arg
      .replaceAll("/run/vespin/credentials", join(root, "credentials"))
      .replaceAll(REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE, workspace);

  const sandboxes = memorySandbox({
    run: async ({ ask }) => {
      const ran = await run(ask.command, ask.args.map(here), {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
      });

      return { exitCode: 0, stdout: ran.stdout, stderr: ran.stderr };
    },
  });

  return { sandboxes, workspace, handedTo: () => readFile(handed, "utf8") };
};

it.effect(
  "hands the workspace to the agent each time, since a boot can take it back after the mount",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "credential-folder-"));
      const machine = yield* Effect.promise(() => bootedMachine(root));
      const place = machine.sandboxes.stand({ name: NAME });

      yield* folderReadied(machine.sandboxes.service, place);
      yield* folderReadied(machine.sandboxes.service, place);

      assert.equal(
        yield* Effect.promise(machine.handedTo),
        `agent ${machine.workspace}\n`.repeat(2),
      );
    }),
);
