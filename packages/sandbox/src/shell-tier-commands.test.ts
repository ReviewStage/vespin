import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { assert, it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import type { CommandResult, RunCommandOptions } from "computesdk";
import { Duration, Effect } from "effect";
import type { TestContext } from "vitest";
import { computeSandbox } from "./compute-sandbox.js";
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

const JOBS = ".computesdk/jobs";

const CLEANUP =
  'for d in "$1"/*; do for f in sup pid; do [ -f "$d/$f" ] && kill -s KILL -- "-$(cat "$d/$f")" 2>/dev/null; done; done; true';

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

function inLocalShell(root: string, envs: RunCommandOptions["env"][] = []) {
  return (command: string, options: RunCommandOptions | undefined) =>
    new Promise<CommandResult>((resolve) => {
      envs.push(options?.env);

      const ran = spawn("sh", ["-c", command], {
        cwd: root,
        env: { PATH: process.env.PATH, TMPDIR: root, ...options?.env },
        ...(options?.timeout === undefined ? undefined : { timeout: options.timeout }),
      });

      const written = { stdout: "", stderr: "" };
      ran.stdout.setEncoding("utf8").on("data", (chunk: string) => (written.stdout += chunk));
      ran.stderr.setEncoding("utf8").on("data", (chunk: string) => (written.stderr += chunk));
      ran.on("close", (code) => resolve({ ...written, exitCode: code ?? 1, durationMs: 0 }));
    });
}

function shellTierSandbox(root: string, envs: RunCommandOptions["env"][] = []) {
  return memorySandbox({ execs: inLocalShell(root, envs) }, { commands: SHELL_TIER_COMMANDS });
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
  "a bounded run hands its env to its launch alone, answers its exit and output, and leaves no output in the box",
  (context) =>
    Effect.gen(function* () {
      const root = yield* boxRoot(context);
      const envs: RunCommandOptions["env"][] = [];
      const { service } = shellTierSandbox(root, envs);
      const opened = yield* service.create(CREATE_ASK);

      const ran = yield* service.run(opened, {
        command: "sh",
        args: ["-c", "sleep 1; echo ran; exit 2"],
        env: { TOKEN: SECRET },
        within: EXIT_READ,
      });

      const jobs = join(root, JOBS);

      assert.deepEqual(
        {
          ran,
          jobsLeft: existsSync(jobs) ? readdirSync(jobs) : [],
          execsHandedSecret: envs.filter((env) => env?.TOKEN === SECRET).length,
        },
        { ran: { exitCode: 2, stdout: "ran\n", stderr: "" }, jobsLeft: [], execsHandedSecret: 1 },
      );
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
