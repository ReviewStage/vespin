import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  realpath,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { temporaryDirectory } from "@repo/runtime/testing";
import { SandboxRegistry } from "@repo/sandbox";
import { memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { Brand, Context, Effect, Redacted, Result } from "effect";
import { expect } from "vitest";
import type { MachineName, MachineRunning } from "./agent-machine.js";
import { sandboxLifecycle } from "./sandbox-machine.js";

const run = promisify(execFile);

const AGENT_HOME = "/home/agent";

const CREDENTIAL_FOLDER = ".config/vespin";

const TOKEN_NAME = "github-token";

const TOKENS = ["token-first", "token-second"];

const HOME_FOLDER_FILES = [TOKEN_NAME, "github.gitconfig"];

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

const CHMOD_SHIM = [
  "#!/bin/sh",
  'for last in "$@"; do :; done',
  'case "$last" in */.vespin-home.*) [ -e "$SYNC/kill" ] && mkdir "$SYNC/killed" 2>/dev/null && kill -9 "$PPID" && exit 0 ;; esac',
  'PATH="$REAL_PATH" exec chmod "$@"',
].join("\n");

const SHIMS = {
  sudo: SUDO_SHIM,
  chmod: CHMOD_SHIM,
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

const homeWriting = (t: Parameters<typeof temporaryDirectory>[0]) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(async () => realpath(await temporaryDirectory(t, "home-")));

    const home = join(root, "home", "agent");
    yield* Effect.promise(() => mkdir(home, { recursive: true }));
    const bin = yield* Effect.promise(() => shimmed(root));
    const { api, standing } = homeSandbox(root, bin, home);
    const context = yield* Effect.context<DatabaseServices>();

    const lifecycle = sandboxLifecycle(
      Context.add(context, SandboxRegistry, sandboxRegistryOver(api)),
    );

    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    const session = `wrun_${randomUUID()}`;

    yield* Database.use((db) =>
      db.insert(agentSessionSandboxTable).values({
        sessionId: session,
        agentId,
        provider: api.provider,
        instanceId: standing.name,
        recordedAt: new Date(0),
      }),
    );

    const place = {
      machine: AGENT_MACHINE.VERCEL,
      session,
      name: nameOf(standing.name),
      running: runningOf(standing.running),
    };

    return {
      root,
      folder: join(home, CREDENTIAL_FOLDER),
      write: (token: string) =>
        Effect.result(lifecycle.writeGitHubCredential(place, credentialOf(token))),
    };
  });

it.effect(
  "a home file renewed while another renewal removes it still lands whole and private",
  (t) =>
    Effect.gen(function* () {
      const { folder, write } = yield* homeWriting(t);

      const written = yield* Effect.all(TOKENS.map(write), { concurrency: "unbounded" });

      const landed = yield* Effect.promise(() => readFile(join(folder, TOKEN_NAME), "utf8"));
      const mode = yield* Effect.promise(() => stat(join(folder, TOKEN_NAME)));
      const left = yield* Effect.promise(() => readdir(folder));

      expect(written.filter(Result.isFailure)).toEqual([]);
      expect(TOKENS).toContain(landed);
      expect(mode.mode & 0o777).toBe(0o600);
      expect(left.toSorted()).toEqual(HOME_FOLDER_FILES);
    }).pipe(Effect.provide(getTestDB())),
);

it.effect("a home file write killed midway leaves no copy of it once the next write lands", (t) =>
  Effect.gen(function* () {
    const { root, folder, write } = yield* homeWriting(t);
    yield* Effect.promise(() => writeFile(join(root, "sync", "kill"), ""));

    const [token = "", next = ""] = TOKENS;
    const killed = yield* write(token);
    const written = yield* write(next);

    const landed = yield* Effect.promise(() => readFile(join(folder, TOKEN_NAME), "utf8"));
    const left = yield* Effect.promise(() => readdir(folder));

    expect(Result.isFailure(killed)).toBe(true);
    expect(Result.isSuccess(written)).toBe(true);
    expect(landed).toBe(next);
    expect(left.toSorted()).toEqual(HOME_FOLDER_FILES);
  }).pipe(Effect.provide(getTestDB())),
);

it.effect("a home file write clears the staging an earlier killed write left behind", (t) =>
  Effect.gen(function* () {
    const { root, write } = yield* homeWriting(t);
    const [token = "", next = ""] = TOKENS;
    const stale = join(root, "tmp", "vespin-home-stale");
    yield* Effect.promise(async () => {
      await mkdir(stale, { recursive: true });
      await writeFile(join(stale, "0"), token);
      await utimes(stale, 0, 0);
    });

    const written = yield* write(next);
    const left = yield* Effect.promise(() => readdir(join(root, "tmp")));

    expect(Result.isSuccess(written)).toBe(true);
    expect(left).toEqual([]);
  }).pipe(Effect.provide(getTestDB())),
);
