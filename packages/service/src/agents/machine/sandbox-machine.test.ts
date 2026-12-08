import { execFile } from "node:child_process";
import { chmod, mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { getTestDB } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { temporaryDirectory } from "@repo/runtime/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { Brand, Effect, Redacted, Result } from "effect";
import { expect } from "vitest";
import type { MachineName, MachineRunning } from "./agent-machine.js";
import { sandboxLifecycle } from "./sandbox-machine.js";

const run = promisify(execFile);

const AGENT_HOME = "/home/agent";

const CREDENTIAL_FOLDER = ".config/vespin";

const TOKEN_NAME = "github-token";

const TOKENS = ["token-first", "token-second"];

const WAIT_TICKS = 300;

const SUDO_SHIM = [
  "#!/bin/sh",
  'while [ "$#" -gt 0 ]; do',
  '  case "$1" in -n) shift ;; -u) shift 2 ;; *) break ;; esac',
  "done",
  '[ "$1" = chown ] && exit 0',
  'exec "$@"',
].join("\n");

const WAIT_FOR = (mark: string) =>
  `n=0; until [ -e "$SYNC/${mark}" ] || [ "$n" -ge ${WAIT_TICKS} ]; do sleep 0.01; n=$((n + 1)); done`;

const RM_SHIM = [
  "#!/bin/sh",
  'for last in "$@"; do :; done',
  `case "$last" in */${TOKEN_NAME}) ;; *) PATH="$REAL_PATH" exec rm "$@" ;; esac`,
  'mkdir "$SYNC/first" 2>/dev/null && PATH="$REAL_PATH" exec rm "$@"',
  WAIT_FOR("created"),
  'PATH="$REAL_PATH" rm "$@"',
  ': > "$SYNC/removed"',
].join("\n");

const INSTALL_SHIM = [
  "#!/bin/sh",
  'mode="$2"; from="$4"; to="$5"',
  `case "$to" in */${TOKEN_NAME}) ;; *) cat -- "$from" > "$to" && exec chmod "$mode" -- "$to" ;; esac`,
  'if mkdir "$SYNC/installing" 2>/dev/null; then',
  `  cat -- "$from" > "$to"; : > "$SYNC/created"; ${WAIT_FOR("removed")}`,
  '  chmod "$mode" -- "$to"; settled=$?; : > "$SYNC/settled"; exit "$settled"',
  "fi",
  WAIT_FOR("settled"),
  'cat -- "$from" > "$to" && chmod "$mode" -- "$to"',
].join("\n");

const REALPATH_SHIM = [
  "#!/bin/sh",
  'for path in "$@"; do :; done',
  'rest=""',
  'until [ -d "$path" ]; do rest="/$(basename -- "$path")$rest"; path="$(dirname -- "$path")"; done',
  'printf "%s%s\\n" "$(cd -- "$path" && pwd -P)" "$rest"',
].join("\n");

const MV_SHIM = [
  "#!/bin/sh",
  '[ "$1" = -fT ] && shift && set -- -f "$@"',
  'PATH="$REAL_PATH" exec mv "$@"',
].join("\n");

const SHIMS = {
  sudo: SUDO_SHIM,
  rm: RM_SHIM,
  install: INSTALL_SHIM,
  realpath: REALPATH_SHIM,
  mv: MV_SHIM,
};

const nameOf = Brand.nominal<MachineName>();

const runningOf = Brand.nominal<MachineRunning>();

const shimmed = async (root: string) => {
  const bin = join(root, "bin");
  await mkdir(bin, { recursive: true });
  await mkdir(join(root, "sync"), { recursive: true });

  for (const [name, script] of Object.entries(SHIMS)) {
    await writeFile(join(bin, name), script);
    await chmod(join(bin, name), 0o755);
  }

  return bin;
};

function homeSandbox(root: string, bin: string, home: string) {
  const sandbox = memorySandbox({
    run: async (command) => {
      if (command.ask.command !== "bash") return undefined;
      const [, script = "", name = "", staging = "", ...rest] = command.ask.args;

      for (const { file } of sandbox.state.files.filter((each) =>
        each.file.path.startsWith(`${staging}/`),
      )) {
        await mkdir(dirname(join(root, file.path)), { recursive: true });
        await writeFile(join(root, file.path), file.contents);
      }

      return run(
        "bash",
        ["-c", script.replaceAll(AGENT_HOME, home), name, join(root, staging), ...rest],
        {
          env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH ?? ""}`,
            REAL_PATH: process.env.PATH ?? "",
            SYNC: join(root, "sync"),
          },
        },
      ).then(
        (ran) => ({ exitCode: 0, stdout: ran.stdout, stderr: ran.stderr }),
        (failure: { code?: number; stdout?: string; stderr?: string }) => ({
          exitCode: failure.code ?? 1,
          stdout: failure.stdout ?? "",
          stderr: failure.stderr ?? "",
        }),
      );
    },
  });

  return { api: sandbox.service, standing: sandbox.stand({ name: "home-sandbox" }) };
}

const credentialOf = (token: string) =>
  Effect.succeed({
    token: Redacted.make(token),
    fullName: "acme/relay",
    access: { kind: GITHUB_ACCESS.APP },
  });

it.effect(
  "a home file renewed while another renewal removes it still lands whole and private",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(async () =>
        realpath(await temporaryDirectory(t, "home-")),
      );

      const home = join(root, "home", "agent");
      const folder = join(home, CREDENTIAL_FOLDER);
      yield* Effect.promise(() => mkdir(home, { recursive: true }));
      const bin = yield* Effect.promise(() => shimmed(root));
      const { api, standing } = homeSandbox(root, bin, home);
      const lifecycle = sandboxLifecycle(api, yield* Effect.context<DatabaseServices>());

      const place = {
        machine: AGENT_MACHINE.VERCEL,
        session: "session-home",
        name: nameOf(standing.name),
        running: runningOf(standing.running),
      };

      const written = yield* Effect.all(
        TOKENS.map((token) =>
          Effect.result(lifecycle.writeGitHubCredential(place, credentialOf(token))),
        ),
        { concurrency: "unbounded" },
      );

      const landed = yield* Effect.promise(() => readFile(join(folder, TOKEN_NAME), "utf8"));
      const mode = yield* Effect.promise(() => stat(join(folder, TOKEN_NAME)));
      const left = yield* Effect.promise(() => readdir(folder));

      expect(written.filter(Result.isFailure)).toEqual([]);
      expect(TOKENS).toContain(landed);
      expect(mode.mode & 0o777).toBe(0o600);
      expect(left.toSorted()).toEqual([TOKEN_NAME, "github.gitconfig"]);
    }).pipe(Effect.provide(getTestDB())),
);
