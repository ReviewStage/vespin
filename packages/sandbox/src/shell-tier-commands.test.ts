import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, expect, it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import type { CommandResult, RunCommandOptions } from "computesdk";
import { Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import type { TestContext } from "vitest";
import { computeSandbox } from "./compute-sandbox.js";
import { NATIVE_BACKSTOP } from "./native-commands.js";
import { SHELL_TIER_COMMANDS } from "./shell-tier-commands.js";
import { memoryFileBytes, memorySessionOf } from "./testing/memory-provider.js";
import { memorySandbox } from "./testing/memory-sandbox.js";
import { COMMAND_GONE } from "./vocabulary.js";

const CREATE_ASK = {
  label: "shell-tier-fixture",
  from: { blank: true },
  tags: {},
  env: {},
} as const;

const SECRET = "open sesame, said the fixture";

const SAID_BACK = "OPEN SESAME, SAID THE FIXTURE";

const EXIT_READ = Duration.seconds(20);

const STOPPED_BY_TERM = 143;

const REPLY_CAP = 4096;

const JOBS = ".computesdk/jobs";

const CLEANUP =
  'for d in "$1"/*; do for f in sup pid; do [ -f "$d/$f" ] && kill -s KILL -- "-$(cat "$d/$f")" 2>/dev/null; done; done; true';

const SUDO_LOGGING = [
  "#!/usr/bin/env bash",
  'printf "%s\\n" "$*" >> "$(dirname "$0")/sudo.log"',
  'while [ "$1" != -- ]; do',
  '  case "$1" in',
  '    --preserve-env=*) for name in $(tr , " " <<< "${1#*=}"); do echo "ENV=$name=${!name}"; done >> "$(dirname "$0")/sudo.log" ;;',
  "    -E) for name in $(compgen -e); do case $name=${!name} in ENV=* | *'=()'*) unset $name ;; esac; done ;;",
  "  esac",
  "  shift",
  "done",
  "shift",
  'exec "$@"',
].join("\n");

const MKDIR_ON_FULL_DISK = [
  "#!/bin/sh",
  '[ "$1" = -p ] && exec /bin/mkdir "$@"',
  'echo "mkdir: cannot create directory: No space left on device" >&2',
  "exit 1",
].join("\n");

function filesUnder(folder: string): readonly string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);

    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const boxRoot = (context: TestContext) =>
  Effect.promise(async () => {
    const root = await temporaryDirectory(context, "shell-tier");

    context.onTestFinished(() => {
      execFileSync("sh", ["-c", CLEANUP, "sh", join(root, JOBS)]);
    });

    return root;
  });

interface RecordedExec {
  readonly command: string;
  readonly options: RunCommandOptions | undefined;
}

function inLocalShell(root: string, calls: RecordedExec[] = []) {
  return (command: string, options: RunCommandOptions | undefined) =>
    new Promise<CommandResult>((resolve) => {
      calls.push({ command, options });

      const ran = spawn("sh", ["-c", command], {
        cwd: options?.cwd ?? root,
        env: { PATH: process.env.PATH, TMPDIR: root, ...options?.env },
        ...(options?.timeout === undefined ? undefined : { timeout: options.timeout }),
      });

      const written = { stdout: "", stderr: "" };
      ran.stdout.setEncoding("utf8").on("data", (chunk: string) => (written.stdout += chunk));
      ran.stderr.setEncoding("utf8").on("data", (chunk: string) => (written.stderr += chunk));
      ran.on("close", (code) => resolve({ ...written, exitCode: code ?? 1, durationMs: 0 }));
    });
}

function shellTierSandbox(root: string, calls: RecordedExec[] = []) {
  return memorySandbox({ execs: inLocalShell(root, calls) }, { commands: SHELL_TIER_COMMANDS });
}

it.effect(
  "a detached command takes its env through the exec, never a file in the box, and answers its exit and stderr",
  (context) =>
    Effect.gen(function* () {
      const root = yield* boxRoot(context);
      const { service } = shellTierSandbox(root);
      const opened = yield* service.create(CREATE_ASK);

      const id = yield* service.start(opened, {
        command: "sh",
        args: ["-c", 'printf "%s\\n" "$TOKEN" | tr a-z A-Z >&2; exit 3'],
        env: { TOKEN: SECRET },
        sudo: false,
      });

      const exit = yield* service.commandExit(opened, id, EXIT_READ);
      const stderr = yield* service.commandStderrTail(opened, id);
      const written = filesUnder(join(root, JOBS)).map((path) => readFileSync(path, "utf8"));

      assert.deepEqual(
        { exit, stderr, secretWritten: written.some((text) => text.includes(SECRET)) },
        { exit: 3, stderr: SAID_BACK, secretWritten: false },
      );
    }),
);

it.effect("a command a full disk kept from starting says the disk is full", (context) =>
  Effect.gen(function* () {
    const root = yield* boxRoot(context);
    writeFileSync(join(root, "mkdir"), MKDIR_ON_FULL_DISK, { mode: 0o755 });
    const { service } = shellTierSandbox(root);
    const opened = yield* service.create(CREATE_ASK);

    const failure = yield* Effect.flip(
      service.start(opened, {
        command: "true",
        args: [],
        env: { PATH: `${root}:${process.env.PATH ?? ""}` },
        sudo: false,
      }),
    );

    expect(failure.message).toContain("No space left on device");
    expect(failure.message).not.toContain("job-exists");
  }),
);

it.effect("a command whose supervisor never came up says so", (context) =>
  Effect.gen(function* () {
    const root = yield* boxRoot(context);

    for (const tool of ["setsid", "sleep"]) {
      writeFileSync(join(root, tool), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    }

    const { service } = shellTierSandbox(root);
    const opened = yield* service.create(CREATE_ASK);

    const failure = yield* Effect.flip(
      service.start(opened, {
        command: "true",
        args: [],
        env: { PATH: `${root}:${process.env.PATH ?? ""}` },
        sudo: false,
      }),
    );

    expect(failure.message).toContain("process did not start (supervisor-did-not-start)");
  }),
);

it.effect(
  "a command run through sudo takes its env whole, and sudo logs no value of it",
  (context) =>
    Effect.gen(function* () {
      const root = yield* boxRoot(context);
      writeFileSync(join(root, "sudo"), SUDO_LOGGING, { mode: 0o755 });
      const { service } = shellTierSandbox(root);
      const opened = yield* service.create(CREATE_ASK);

      const id = yield* service.start(opened, {
        command: "sh",
        args: ["-c", 'printf "%s|%s|%s" "$TOKEN" "$ENV" "$CALLED" >&2'],
        cwd: root,
        env: {
          PATH: `${root}:${process.env.PATH ?? ""}`,
          TOKEN: SECRET,
          ENV: "production",
          CALLED: "() empty",
        },
        sudo: true,
      });

      yield* service.commandExit(opened, id, EXIT_READ);

      expect({
        taken: yield* service.commandStderrTail(opened, id),
        logged: readFileSync(join(root, "sudo.log"), "utf8").includes(SECRET),
      }).toEqual({ taken: `${SECRET}|production|() empty`, logged: false });
    }),
);

it.effect(
  "the shell outside sudo never takes the home or name of the user a command runs as",
  (context) =>
    Effect.gen(function* () {
      const root = yield* boxRoot(context);
      writeFileSync(join(root, "sudo"), SUDO_LOGGING, { mode: 0o755 });
      const calls: RecordedExec[] = [];
      const { service } = shellTierSandbox(root, calls);
      const opened = yield* service.create(CREATE_ASK);
      const kept = { PATH: `${root}:${process.env.PATH ?? ""}`, TOKEN: SECRET };

      const id = yield* service.start(opened, {
        command: "sh",
        args: ["-c", 'printf "%s" "$TOKEN" >&2'],
        cwd: root,
        env: { ...kept, HOME: "/home/agent", USER: "agent", LOGNAME: "agent" },
        user: "agent",
      });

      yield* service.commandExit(opened, id, EXIT_READ);

      expect(yield* service.commandStderrTail(opened, id)).toBe(SECRET);
      expect(
        calls.flatMap(({ options }) => (options?.env === undefined ? [] : [options.env])),
      ).toEqual([kept]);
    }),
);

it.effect(
  "a detached command another service instance started takes stdin and answers its exit",
  (context) =>
    Effect.gen(function* () {
      const root = yield* boxRoot(context);
      const memory = shellTierSandbox(root);
      const opened = yield* memory.service.create(CREATE_ASK);

      const id = yield* memory.service.start(opened, {
        command: "sh",
        args: ["-c", 'read line; printf "%s\\n" "$line" >&2; exit 5'],
        stdin: true,
        sudo: false,
      });

      const fresh = computeSandbox(memory.provider, {
        vcpus: 2,
        files: memoryFileBytes,
        sessionOf: memorySessionOf,
      });

      yield* fresh.commandInput(opened, id, {
        bytes: new TextEncoder().encode("hello\n"),
        close: true,
      });

      assert.deepEqual(
        {
          exit: yield* fresh.commandExit(opened, id, EXIT_READ),
          stderr: yield* fresh.commandStderrTail(opened, id),
        },
        { exit: 5, stderr: "hello" },
      );
    }),
);

it.effect("a stopped detached command answers the signal that ended it", (context) =>
  Effect.gen(function* () {
    const { service } = shellTierSandbox(yield* boxRoot(context));
    const opened = yield* service.create(CREATE_ASK);
    const id = yield* service.start(opened, { command: "sleep", args: ["60"], sudo: false });

    yield* service.kill(opened, id);

    assert.equal(yield* service.commandExit(opened, id, Duration.zero), STOPPED_BY_TERM);
  }),
);

it.effect(
  "a detached command whose box went down under it reads as gone and can be killed",
  (context) =>
    Effect.gen(function* () {
      const root = yield* boxRoot(context);
      const { service } = shellTierSandbox(root);
      const opened = yield* service.create(CREATE_ASK);
      const id = yield* service.start(opened, { command: "sleep", args: ["60"], sudo: false });

      assert.equal(yield* service.commandExit(opened, id, Duration.zero), null);

      execFileSync("sh", ["-c", CLEANUP, "sh", join(root, JOBS)]);

      assert.equal(yield* service.commandExit(opened, id, Duration.zero), COMMAND_GONE);
      assert.equal(yield* service.commandExit(opened, id, Duration.seconds(1)), COMMAND_GONE);

      yield* service.kill(opened, id);
    }),
);

it.effect("a detached command's exit is answered where the log it left cannot be read", (context) =>
  Effect.gen(function* () {
    const inShell = inLocalShell(yield* boxRoot(context));

    const { service } = memorySandbox(
      {
        execs: async (command, options) => {
          const ran = await inShell(command, options);

          return { ...ran, stdout: ran.stdout.slice(0, REPLY_CAP) };
        },
      },
      { commands: SHELL_TIER_COMMANDS },
    );

    const opened = yield* service.create(CREATE_ASK);

    const id = yield* service.start(opened, {
      command: "sh",
      args: ["-c", "head -c 400000 /dev/zero | tr '\\0' x; exit 3"],
      sudo: false,
    });

    expect(yield* service.commandExit(opened, id, EXIT_READ)).toBe(3);
  }),
);

it.effect("a kill settles when the command's supervisor is stuck and records no exit", (context) =>
  Effect.gen(function* () {
    const root = yield* boxRoot(context);
    const { service } = shellTierSandbox(root);
    const opened = yield* service.create(CREATE_ASK);
    const id = yield* service.start(opened, { command: "sleep", args: ["60"], sudo: false });
    const job = join(root, JOBS, id);
    process.kill(Number(readFileSync(join(job, "sup"), "utf8")), "SIGSTOP");

    const killed = yield* Effect.exit(service.kill(opened, id));

    expect(killed._tag).toBe("Success");
  }),
);

it.effect(
  "a bounded run executes in a single direct exec with cwd, env, timeout, and output, leaving no job files or leaked secrets",
  (context) =>
    Effect.gen(function* () {
      const root = yield* boxRoot(context);
      const subdir = join(root, "sub");
      mkdirSync(subdir);
      const calls: RecordedExec[] = [];
      const { service } = shellTierSandbox(root, calls);
      const opened = yield* service.create(CREATE_ASK);

      const ran = yield* service.run(opened, {
        command: "sh",
        args: ["-c", 'printf "%s:%s\\n" "$(pwd)" "$TOKEN"; printf "warn\\n" >&2; exit 2'],
        cwd: subdir,
        env: { TOKEN: SECRET },
        within: EXIT_READ,
      });

      const jobs = join(root, JOBS);

      expect(ran).toEqual({ exitCode: 2, stdout: `${subdir}:${SECRET}\n`, stderr: "warn\n" });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.options?.cwd).toBe(subdir);
      expect(calls[0]?.options?.env).toEqual({ TOKEN: SECRET });
      expect(calls[0]?.options?.timeout).toBe(
        Duration.toMillis(Duration.sum(EXIT_READ, NATIVE_BACKSTOP)),
      );
      expect(calls[0]?.command.includes(SECRET)).toBe(false);
      expect(existsSync(jobs)).toBe(false);
    }),
);

it.effect("a direct run that outlasts its bound settles as timed out without hanging", () =>
  Effect.gen(function* () {
    const { service } = memorySandbox(
      { execs: () => new Promise(() => {}) },
      { commands: SHELL_TIER_COMMANDS },
    );

    const opened = yield* service.create(CREATE_ASK);

    const running = yield* Effect.forkChild(
      service.run(opened, { command: "sleep", args: ["60"], within: Duration.seconds(5) }),
    );

    yield* TestClock.adjust(Duration.seconds(20));
    const ran = yield* Fiber.join(running);

    expect(ran.exitCode).toBe(124);
    expect(ran.stderr).toContain("the command outlasted its bound");
  }),
);

it.effect("what a command makes in the box is readable by the box's other users", (context) =>
  Effect.gen(function* () {
    const root = yield* boxRoot(context);
    const { service } = shellTierSandbox(root);
    const opened = yield* service.create(CREATE_ASK);

    const ran = yield* service.run(opened, {
      command: "sh",
      args: ["-c", 'mkdir "$1/made" && : > "$1/made/file"', "sh", root],
      within: EXIT_READ,
    });

    const id = yield* service.start(opened, {
      command: "sh",
      args: ["-c", 'mkdir "$1/started" && : > "$1/started/file"', "sh", root],
      sudo: false,
    });

    yield* service.commandExit(opened, id, EXIT_READ);

    const mode = (path: string) => (statSync(join(root, path)).mode & 0o777).toString(8);

    assert.deepEqual(
      {
        exit: ran.exitCode,
        made: [mode("made"), mode("made/file")],
        started: [mode("started"), mode("started/file")],
      },
      { exit: 0, made: ["755", "644"], started: ["755", "644"] },
    );
  }),
);

it.effect("a command id that names no shell-tier job reads as gone", (context) =>
  Effect.gen(function* () {
    const { service } = shellTierSandbox(yield* boxRoot(context));
    const opened = yield* service.create(CREATE_ASK);

    assert.equal(yield* service.commandExit(opened, "cmd_before_the_deploy"), COMMAND_GONE);
  }),
);
