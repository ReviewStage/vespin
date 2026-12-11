import {
  CommandExitError,
  type CommandHandle,
  type CommandResult,
  InstaboxError,
  type Sandbox as InstaboxSandbox,
} from "@insforge/instabox-sdk";
import { Duration } from "effect";
import {
  commandLine,
  commandWords,
  outerEnv,
  runsInPlace,
  SUDO_IDENTITY,
} from "../command-line.js";
import {
  abortedWith,
  BOUND_PASSED_EXIT,
  type CommandOutput,
  endWithin,
  type NativeCommands,
  type NativeProcess,
} from "../native-commands.js";
import type { DetachedCommandAsk } from "../vocabulary.js";

const ATTACHED_MOST = Duration.minutes(10);

const JOB_LOST = "job_lost";

const NO_OUTPUT: CommandOutput = { stdout: "", stderr: "" };

const STOPPED = { exitCode: undefined, output: NO_OUTPUT };

function settled(result: CommandResult) {
  return {
    exitCode: result.timedOut ? BOUND_PASSED_EXIT : result.exitCode,
    output: { stdout: result.stdout, stderr: result.stderr },
  };
}

function finished(cause: unknown) {
  if (cause instanceof CommandExitError) return settled(cause);

  if (cause instanceof InstaboxError && cause.code === JOB_LOST) {
    return { exitCode: undefined, output: NO_OUTPUT };
  }

  throw cause;
}

function envOf(ask: DetachedCommandAsk) {
  const env = outerEnv(ask, SUDO_IDENTITY.FROM_TARGET);

  return env === undefined ? undefined : { envs: { ...env } };
}

function lineOf(ask: DetachedCommandAsk) {
  return commandLine(commandWords(ask, SUDO_IDENTITY.FROM_TARGET));
}

function ranAttached(box: InstaboxSandbox, ask: DetachedCommandAsk, within: Duration.Duration) {
  const stopping = new AbortController();
  const bound = Duration.min(within, ATTACHED_MOST);

  const ended = box.commands
    .run(lineOf(ask), {
      ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
      ...envOf(ask),
      timeoutMs: Duration.toMillis(bound),
      signal: stopping.signal,
    })
    .then(settled, (cause: unknown) => (stopping.signal.aborted ? STOPPED : finished(cause)));

  const process: NativeProcess = {
    id: "",
    ended: (within, signal) =>
      endWithin(within, signal, async (waiting) => (await abortedWith(waiting, ended)).exitCode),
    output: async (signal) => (await abortedWith(signal, ended)).output,
    signaled: async () => {
      stopping.abort();
    },
    stdin: undefined,
    released: () => undefined,
  };

  return process;
}

function jobProcess(handle: CommandHandle): NativeProcess {
  const waited = (signal: AbortSignal) => handle.wait({ signal }).then(settled, finished);

  return {
    id: handle.jobId,
    ended: (within, signal) =>
      endWithin(within, signal, async (waiting) => (await waited(waiting)).exitCode),
    output: async (signal) => (await waited(signal)).output,
    signaled: async (sent) => {
      await handle.kill(sent);
    },
    stdin: undefined,
    released: () => undefined,
  };
}

export const instaboxCommands: NativeCommands<InstaboxSandbox> = {
  stdin: false,
  run: async (box, { ask, within }) => ranAttached(box, { ...ask, sudo: false }, within),
  start: (box, ask, signal) =>
    box.commands
      .run(lineOf(ask), {
        ...(runsInPlace(ask) && ask.cwd !== undefined ? { cwd: ask.cwd } : undefined),
        ...envOf(ask),
        background: true,
        separateStderr: true,
        signal,
      })
      .then(jobProcess),
  attach: (box, id, signal) => box.commands.connect(id, { signal }).then(jobProcess),
};
