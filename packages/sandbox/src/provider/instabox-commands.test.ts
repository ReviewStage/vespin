import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type CommandResult, Commands, Sandbox } from "@insforge/instabox-sdk";
import { temporaryDirectory } from "@repo/wire/testing";
import { Duration, Option } from "effect";
import { afterEach, assert, it, vi } from "vitest";
import { instaboxCommands } from "./instabox-commands.js";

const SETUP_EXITS = "vespin-setup: install 0\nvespin-setup: build 0\n";

const STDOUT_LINES = 20_000;

afterEach(() => {
  vi.restoreAllMocks();
});

function boxRunningHere(home: string) {
  const commands: Commands = Object.create(Commands.prototype);
  Object.assign(commands, { defaultEnvs: {}, http: { requestTimeout: () => 60_000 } });

  vi.spyOn(commands, "exec").mockImplementation(async (script, options = {}) => {
    const ran = spawnSync("bash", ["-c", script], {
      input: options.stdin,
      env: { PATH: process.env.PATH, HOME: home, ...options.envs },
      encoding: "utf8",
    });

    const result: CommandResult = {
      stdout: ran.stdout,
      stderr: ran.stderr,
      exitCode: ran.status ?? -1,
      timedOut: false,
      truncated: false,
    };

    return result;
  });

  const box: Sandbox = Object.create(Sandbox.prototype);
  Object.defineProperty(box, "commands", { value: commands });

  return box;
}

it("a setup's stdout never crowds its exit markers out of its stderr on Instabox", async (t) => {
  const box = boxRunningHere(await temporaryDirectory(t, "instabox-jobs"));
  const signal = new AbortController().signal;

  const started = await instaboxCommands.start(
    box,
    {
      command: "bash",
      args: ["-c", `seq ${STDOUT_LINES}; printf '${SETUP_EXITS.replaceAll("\n", "\\n")}' >&2`],
      sudo: false,
    },
    signal,
  );

  const job = await instaboxCommands.attach(box, started.id, signal);

  assert.deepEqual(await job.ended(Duration.seconds(5), signal), Option.some(0));
  assert.equal((await job.output(signal)).stderr, SETUP_EXITS);
});

it("a command as another user starts on Instabox though that user's home is closed to the box's own user", async (t) => {
  const jobsHome = await temporaryDirectory(t, "instabox-jobs");
  const closed = await temporaryDirectory(t, "instabox-closed-home");
  writeFileSync(join(closed, "file"), "");
  const box = boxRunningHere(jobsHome);

  const started = await instaboxCommands.start(
    box,
    {
      command: "node",
      args: ["runner.js"],
      env: { HOME: join(closed, "file", "agent"), USER: "agent", LOGNAME: "agent" },
      user: "agent",
    },
    new AbortController().signal,
  );

  assert.notEqual(started.id, "");
});
