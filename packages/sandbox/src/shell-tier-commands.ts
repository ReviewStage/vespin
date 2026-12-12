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

const BOUNDED_RETENTION = Duration.minutes(1);

const JOBS_ROOT_FOUND = 'r=$TMPDIR; [ -n "$r" ] || r=/tmp';

function goneIfMissing(cause: unknown): never {
  if (cause instanceof Error && SHELL_TIER_MISSING.test(cause.message)) {
    throw new CommandGone({ detail: cause.message });
  }

  throw cause;
}

function runnerOn(instance: ProviderInstance): CommandRunner {
  return (command, options) => instance.runCommand(command, options);
}

function launchedWith(instance: ProviderInstance, env: CommandEnv | undefined): CommandRunner {
  const launch = { pending: true };

  return (command, options) => {
    const first = launch.pending;
    launch.pending = false;

    return instance.runCommand(
      command,
      first && env !== undefined ? { ...options, env: { ...env } } : options,
    );
  };
}

async function jobRemoved(instance: ProviderInstance, jobId: string): Promise<void> {
  if (!SHELL_TIER_JOB_ID.test(jobId)) return;

  await instance
    .runCommand(`${JOBS_ROOT_FOUND}; rm -rf -- "$r/.computesdk/jobs/${jobId}"`)
    .catch(() => undefined);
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

async function outputRead(
  handle: ProcessHandle,
  afterRead: () => Promise<void>,
): Promise<{ readonly stdout: string; readonly stderr: string }> {
  const { stdout, stderr } = await handle.status().catch(goneIfMissing);
  await afterRead();

  return { stdout, stderr };
}

function processOf(
  handle: ProcessHandle,
  afterRead: () => Promise<void> = () => Promise.resolve(),
): NativeProcess {
  return {
    id: handle.jobId,
    ended: (within, signal) =>
      Duration.isZero(within) ? exitRead(handle) : exitAwaited(handle, within, signal),
    output: () => outputRead(handle, afterRead),
    signaled: (sent) => handle.kill(sent).catch(goneIfMissing),
    stdin: {
      written: (bytes) => handle.write(bytes).catch(goneIfMissing),
      closed: () => handle.closeStdin().catch(goneIfMissing),
    },
    released: () => undefined,
  };
}

function jobOptions(ask: DetachedCommandAsk) {
  return {
    ...(runsInPlace(ask) && ask.cwd !== undefined ? { cwd: ask.cwd } : undefined),
    stdin: ask.stdin === true,
  };
}

function started(instance: ProviderInstance, ask: DetachedCommandAsk): Promise<NativeProcess> {
  return startShellProcess(
    launchedWith(instance, outerEnv(ask)),
    commandLine(commandWords(ask)),
    jobOptions(ask),
  ).then((handle) => processOf(handle));
}

function ranBounded(
  instance: ProviderInstance,
  ask: DetachedCommandAsk,
  within: Duration.Duration,
): Promise<NativeProcess> {
  return startShellProcess(launchedWith(instance, outerEnv(ask)), commandLine(commandWords(ask)), {
    ...jobOptions(ask),
    timeoutMs: Duration.toMillis(Duration.sum(within, NATIVE_BACKSTOP)),
    retentionMs: Duration.toMillis(BOUNDED_RETENTION),
  }).then((handle) => processOf(handle, () => jobRemoved(instance, handle.jobId)));
}

async function attached(instance: ProviderInstance, id: string): Promise<NativeProcess> {
  if (!SHELL_TIER_JOB_ID.test(id)) {
    throw new CommandGone({ detail: "the command id names no shell-tier job" });
  }

  return processOf(attachShellProcess(runnerOn(instance), id, { stdin: true }));
}

export const SHELL_TIER_COMMANDS: NativeCommands = {
  stdin: true,
  run: (instance, { ask, within }) => ranBounded(instance, { ...ask, sudo: false }, within),
  start: (instance, ask) => started(instance, ask),
  attach: (instance, id) => attached(instance, id),
};
