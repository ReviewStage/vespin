import { spawnSync } from "node:child_process";
import { ExecProcess, Sailbox } from "@sailresearch/sdk";
import { Duration } from "effect";
import { afterEach, assert, it, vi } from "vitest";
import { CommandGone } from "../native-commands.js";
import { sailCommands } from "./sail-commands.js";

const SECRET = "fixture-secret-env-value-0123456789";

afterEach(() => {
  vi.restoreAllMocks();
});

function ranHere(argv: readonly string[], env: Readonly<Record<string, string>> = {}): ExecProcess {
  const [command = "", ...args] = argv;

  const ran = spawnSync(command, args, {
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  });

  const execed: ExecProcess = Object.create(ExecProcess.prototype);

  vi.spyOn(execed, "wait").mockResolvedValue({
    stdout: ran.stdout,
    stderr: ran.stderr,
    exitCode: ran.status ?? -1,
    timedOut: false,
    stdoutTruncated: false,
    stderrTruncated: false,
  });

  return execed;
}

function boxRunningHere() {
  const box: Sailbox = Object.create(Sailbox.prototype);

  const exec = vi
    .spyOn(box, "exec")
    .mockImplementation(async (argv, options) => ranHere([argv].flat(), options?.env));

  return { box, exec };
}

it("a command started on Sail gets its env values from the env field alone, never its argv", async () => {
  const { box, exec } = boxRunningHere();

  const started = await sailCommands.start(
    box,
    { command: "sh", args: ["-c", 'printf %s "$TOKEN"'], env: { TOKEN: SECRET }, sudo: false },
    new AbortController().signal,
  );

  const output = await started.output(new AbortController().signal);

  assert.notInclude(JSON.stringify(exec.mock.calls[0]?.[0]), SECRET);
  assert.equal(output.stdout, SECRET);
});

it("a reattach Sail answers by starting its launcher afresh reads as gone, never as the command's end", async () => {
  const { box } = boxRunningHere();

  const process = await sailCommands.attach(box, "exec_fixture", new AbortController().signal);

  await process.ended(Duration.seconds(5), new AbortController().signal).then(
    () => assert.fail("a fresh launcher was read as the command's end"),
    (cause: unknown) => assert.instanceOf(cause, CommandGone),
  );
});
