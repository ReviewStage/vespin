import {
  attachShellProcess,
  type CommandRunner,
  type ProcessHandle,
  ProcessWaitTimeoutError,
  type ProviderInstance,
  startShellProcess,
} from "computesdk";
import { Duration, Option } from "effect";
import {
  type CommandEnv,
  commandLine,
  commandWords,
  outerEnv,
  runsInPlace,
} from "./command-line.js";
import {
  CommandGone,
  NATIVE_BACKSTOP,
  type NativeCommands,
  type NativeProcess,
} from "./native-commands.js";
import type { DetachedCommandAsk } from "./vocabulary.js";

const SHELL_TIER_JOB_ID = /^j[0-9a-z]{8}[0-9a-f]{16}$/u;

const SHELL_TIER_MISSING = /not found \(expired or never started\)/u;

const PROCESS_EXITED = "exited";

function goneIfMissing(cause: unknown): never {
  if (cause instanceof Error && SHELL_TIER_MISSING.test(cause.message)) {
    throw new CommandGone({ detail: cause.message });
  }

  throw cause;
}

function runnerOn(instance: ProviderInstance, env: CommandEnv | undefined): CommandRunner {
  return (command, options) =>
    instance.runCommand(command, env === undefined ? options : { ...options, env: { ...env } });
}

function exitRead(handle: ProcessHandle): Promise<Option.Option<number | undefined>> {
  return handle
    .status()
    .then(
      ({ status, exitCode }) =>
        status === PROCESS_EXITED ? Option.some(exitCode ?? undefined) : Option.none(),
      goneIfMissing,
    );
}

function exitAwaited(
  handle: ProcessHandle,
  within: Duration.Duration,
  signal: AbortSignal,
): Promise<Option.Option<number | undefined>> {
  return handle.wait({ timeout: Duration.toMillis(within), signal }).then(
    ({ exitCode }) => Option.some(exitCode),
    (cause: unknown) =>
      cause instanceof ProcessWaitTimeoutError ? Option.none() : goneIfMissing(cause),
  );
}

function processOf(handle: ProcessHandle): NativeProcess {
  return {
    id: handle.jobId,
    ended: (within, signal) =>
      Duration.isZero(within) ? exitRead(handle) : exitAwaited(handle, within, signal),
    output: () => handle.status().then(({ stdout, stderr }) => ({ stdout, stderr }), goneIfMissing),
    signaled: (sent) => handle.kill(sent).catch(goneIfMissing),
    stdin: {
      written: (bytes) => handle.write(bytes).catch(goneIfMissing),
      closed: () => handle.closeStdin().catch(goneIfMissing),
    },
    released: () => undefined,
  };
}

function started(
  instance: ProviderInstance,
  ask: DetachedCommandAsk,
  within: Duration.Duration | undefined,
): Promise<NativeProcess> {
  return startShellProcess(runnerOn(instance, outerEnv(ask)), commandLine(commandWords(ask)), {
    ...(runsInPlace(ask) && ask.cwd !== undefined ? { cwd: ask.cwd } : undefined),
    stdin: ask.stdin === true,
    ...(within === undefined
      ? undefined
      : { timeoutMs: Duration.toMillis(Duration.sum(within, NATIVE_BACKSTOP)) }),
  }).then(processOf);
}

async function attached(instance: ProviderInstance, id: string): Promise<NativeProcess> {
  if (!SHELL_TIER_JOB_ID.test(id)) {
    throw new CommandGone({ detail: "the command id names no shell-tier job" });
  }

  return processOf(attachShellProcess(runnerOn(instance, undefined), id, { stdin: true }));
}

export const SHELL_TIER_COMMANDS: NativeCommands = {
  stdin: true,
  run: (instance, { ask, within }) => started(instance, { ...ask, sudo: false }, within),
  start: (instance, ask) => started(instance, ask, undefined),
  attach: (instance, id) => attached(instance, id),
};
