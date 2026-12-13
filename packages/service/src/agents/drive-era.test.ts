import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect } from "effect";
import { describe, expect } from "vitest";
import { DRIVE_MOVE, DRIVE_TO_DISK, DRIVE_TO_DISK_MODE, driveMovedToDisk } from "./drive-era.js";

function runBash(
  args: readonly string[],
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", args, { cwd: options.cwd, env: options.env });
    const stdout: string[] = [];
    const stderr: string[] = [];

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => stdout.push(chunk));
    child.stderr.on("data", (chunk: string) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        exitCode: code ?? 1,
        stdout: stdout.join(""),
        stderr: stderr.join(""),
      });
    });
  });
}

const STUBBED_MOUNT = {
  mountpoint: '#!/bin/sh\n[ ! -e "$2.unmounted" ]\n',
  umount: '#!/bin/sh\nfind "$2" -mindepth 1 -delete\n: > "$2.unmounted"\n',
} as const;

const driveSandbox = (root: string, binOverrides: Readonly<Record<string, string>> = {}) =>
  Effect.promise(async () => {
    const bin = join(root, "bin");
    await mkdir(join(root, "workspace", ".luke"), { recursive: true });
    await writeFile(join(root, "workspace", ".luke", "state"), "kept");
    await mkdir(bin, { recursive: true });

    for (const [name, script] of Object.entries({ ...STUBBED_MOUNT, ...binOverrides })) {
      await writeFile(join(bin, name), script, { mode: 0o755 });
    }

    const sandboxes = memorySandbox({
      run: (command) => {
        if (command.ask.command !== "sudo" || !command.ask.args.includes(DRIVE_TO_DISK.MIGRATION)) {
          return undefined;
        }

        const [, , flag, script, name, workspace, kept, mark, mode] = command.ask.args;

        return runBash(
          [
            flag ?? "",
            script ?? "",
            name ?? "",
            ...[workspace, kept, mark].map((path) => join(root, path ?? "")),
            mode ?? "",
          ],
          {
            cwd: root,
            env: {
              ...process.env,
              PATH: `${bin}:${process.env.PATH ?? ""}`,
            },
          },
        );
      },
    });

    const place = sandboxes.stand({ name: "drive-era-box" });

    return { api: sandboxes.service, place };
  });

describe("driveMovedToDisk", () => {
  it.effect("reports distinct phase exit codes and names without leaking workspace paths", (t) =>
    Effect.gen(function* () {
      const cases = [
        {
          label: "ENOSPC while copying off drive",
          bin: {
            cp: "#!/bin/sh\necho \"cp: error writing '/workspace/secret-repo/big-file': No space left on device\" >&2\nexit 1\n",
          },
          expected:
            "the sandbox's drive-to-disk migration ended 80: no space left on disk while copying off the drive",
        },
        {
          label: "cp -a error while copying off drive",
          bin: {
            cp: "#!/bin/sh\necho \"cp: cannot open '/workspace/secret-repo/locked': Permission denied\" >&2\nexit 1\n",
          },
          expected: "the sandbox's drive-to-disk migration ended 81: copying off the drive failed",
        },
        {
          label: "umount failure",
          bin: {
            umount: '#!/bin/sh\necho "umount: /workspace: target is busy." >&2\nexit 32\n',
          },
          expected: "the sandbox's drive-to-disk migration ended 82: unmounting the drive failed",
        },
        {
          label: "cp -alf failure while linking onto disk",
          bin: {
            cp: '#!/bin/sh\nif [ "$1" = "-alf" ]; then echo "cp: link failed" >&2; exit 1; fi\nexec /usr/bin/cp "$@"\n',
          },
          expected:
            "the sandbox's drive-to-disk migration ended 83: linking files onto disk failed",
        },
        {
          label: "state folder link failure",
          bin: {
            ln: '#!/bin/sh\necho "ln: failed to create symbolic link" >&2\nexit 1\n',
          },
          expected:
            "the sandbox's drive-to-disk migration ended 84: linking the state folder failed",
        },
        {
          label: "migration mark write failure",
          bin: {
            mv: '#!/bin/sh\necho "mv: cannot move mark" >&2\nexit 1\n',
          },
          expected:
            "the sandbox's drive-to-disk migration ended 85: writing the migration mark failed",
        },
        {
          label: "lock busy",
          bin: {
            flock: "#!/bin/sh\nexit 1\n",
          },
          expected:
            "the sandbox's drive-to-disk migration ended 75: another migration held the lock",
        },
      ] as const;

      for (const item of cases) {
        const root = yield* Effect.promise(() => temporaryDirectory(t, "drive-phase-"));
        const { api, place } = yield* driveSandbox(root, item.bin);
        const failure = yield* Effect.flip(driveMovedToDisk(api, place, DRIVE_TO_DISK_MODE.MOVE));

        expect(failure._tag, item.label).toBe("SandboxUnavailable");
        expect(failure.detail, item.label).toBe(item.expected);
        expect(failure.detail, item.label).not.toContain("secret-repo");
        expect(failure.detail, item.label).not.toContain("big-file");
      }
    }),
  );

  it.effect("falls back to the raw exit code for an unknown failure exit", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({
        run: (command) =>
          command.ask.command === "sudo" && command.ask.args.includes(DRIVE_TO_DISK.MIGRATION)
            ? { exitCode: 137, stdout: "", stderr: "Killed" }
            : undefined,
      });

      const place = sandboxes.stand({ name: "drive-era-unknown" });

      const failure = yield* Effect.flip(
        driveMovedToDisk(sandboxes.service, place, DRIVE_TO_DISK_MODE.MOVE),
      );

      expect(failure._tag).toBe("SandboxUnavailable");
      expect(failure.detail).toBe("the sandbox's drive-to-disk migration ended 137");
    }),
  );

  it.effect("completes when a process holding /workspace exits before kill -KILL reaches it", (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "drive-kill-race-"));
      const workspace = join(root, "workspace");
      yield* Effect.promise(() => mkdir(workspace, { recursive: true }));

      const child = spawn("sleep", ["30"], { cwd: workspace });
      const pid = child.pid;

      expect(pid).toBeDefined();

      const { api, place } = yield* driveSandbox(root, {
        readlink: [
          "#!/bin/sh",
          `if [ "$1" = "/proc/${pid}/cwd" ]; then`,
          `  kill -9 ${pid} 2>/dev/null || true`,
          `  i=0; while [ "$i" -lt 50 ] && kill -0 ${pid} 2>/dev/null; do sleep 0.01; i=$((i + 1)); done`,
          `  printf '%s\\n' "${workspace}"`,
          "  exit 0",
          "fi",
          "exit 1",
          "",
        ].join("\n"),
        ls: "#!/bin/sh\nexit 1\n",
      });

      try {
        const moved = yield* driveMovedToDisk(api, place, DRIVE_TO_DISK_MODE.MOVE);

        expect(moved).toBe(DRIVE_MOVE.MOVED);
      } finally {
        child.kill("SIGKILL");
      }
    }),
  );
});
