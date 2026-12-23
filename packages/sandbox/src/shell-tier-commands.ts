import {
  attachShellProcess,
  type CommandRunner,
  MAX_LONG_POLL_MS,
  type ProcessHandle,
  type ProviderInstance,
  type RunCommandOptions,
  readShellJob,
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
  abortedWith,
  COMMAND_SIGNAL,
  CommandGone,
  type CommandSignal,
  NATIVE_BACKSTOP,
  type NativeCommands,
  type NativeProcess,
} from "./native-commands.js";
import type { DetachedCommandAsk } from "./vocabulary.js";

const SHELL_TIER_JOB_ID = /^j[0-9a-z]{8}[0-9a-f]{16}$/u;

const SHELL_TIER_MISSING = /not found \(expired or never started\)/u;

const JOB_STATE = { EXITED: "exited", MISSING: "missing" } as const;

const PAST_THE_LOG = Number.MAX_SAFE_INTEGER;

const JOBS_ROOT_FOUND = 'r=$TMPDIR; [ -n "$r" ] || r=/tmp';

const GROUP_SIGNAL_BOUND = Duration.seconds(10);

const SUPERVISOR_READ_BOUND = Duration.seconds(10);

const UNRECORDED = { UNSUPERVISED: "unsupervised", KILLED: "killed" } as const;

const UNRECORDED_DETAIL: ReadonlyMap<string, string> = new Map([
  [UNRECORDED.UNSUPERVISED, "the command's supervisor ended without recording its exit"],
  [UNRECORDED.KILLED, "the command was killed and its supervisor recorded no exit"],
]);

function unrecordedScript(jobId: string): string {
  return [
    `${JOBS_ROOT_FOUND}; d="$r/.computesdk/jobs/${jobId}"; s=$(cat "$d/sup" 2>/dev/null) || exit 0; [ -e "$d/exit" ] && exit 0`,
    `if ! kill -0 "$s" 2>/dev/null || { [ -r "/proc/$s/cmdline" ] && ! grep -q ${jobId} "/proc/$s/cmdline"; }; then [ -e "$d/exit" ] || echo ${UNRECORDED.UNSUPERVISED}; exit 0; fi`,
    `sig=$(cat "$d/signal" 2>/dev/null) && pg=$(cat "$d/pid") && [ -r /proc/self/stat ] || exit 0`,
    `dead=Z; [ "$sig" = ${COMMAND_SIGNAL.KILL} ] && dead=D`,
    `sed 's/.*) //' /proc/[0-9]*/stat 2>/dev/null | { while read -r st _ g _; do [ "$g" = "$pg" ] && case $st in Z|X|"$dead") ;; *) exit 1 ;; esac; done; true; } || exit 0`,
    `sleep 0.5 2>/dev/null || sleep 1; [ -e "$d/exit" ] || echo ${UNRECORDED.KILLED}`,
  ].join("; ");
}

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

const SIGNAL_NAME = {
  [COMMAND_SIGNAL.TERM]: "TERM",
  [COMMAND_SIGNAL.KILL]: "KILL",
} as const satisfies Record<CommandSignal, string>;

async function groupSignaledAcrossUsers(
  instance: ProviderInstance,
  jobId: string,
  sent: CommandSignal,
): Promise<void> {
  if (!SHELL_TIER_JOB_ID.test(jobId)) return;

  await instance
    .runCommand(
      `${JOBS_ROOT_FOUND}; pg=$(cat "$r/.computesdk/jobs/${jobId}/pid" 2>/dev/null) && [ ! -e "$r/.computesdk/jobs/${jobId}/exit" ] && sudo -n kill -s ${SIGNAL_NAME[sent]} -- "-$pg" 2>/dev/null; true`,
      { timeout: Duration.toMillis(GROUP_SIGNAL_BOUND) },
    )
    .catch(() => undefined);
}

async function signalSent(
  instance: ProviderInstance,
  handle: ProcessHandle,
  sent: CommandSignal,
): Promise<void> {
  await groupSignaledAcrossUsers(instance, handle.jobId, sent);

  await handle.kill(sent).catch(goneIfMissing);
}

async function goneIfUnrecorded(instance: ProviderInstance, jobId: string): Promise<void> {
  if (!SHELL_TIER_JOB_ID.test(jobId)) return;

  const { stdout } = await instance.runCommand(unrecordedScript(jobId), {
    timeout: Duration.toMillis(SUPERVISOR_READ_BOUND),
  });

  const unrecorded = UNRECORDED_DETAIL.get(stdout.trim());

  if (unrecorded !== undefined) throw new CommandGone({ detail: unrecorded });
}

async function exitRead(
  instance: ProviderInstance,
  jobId: string,
  waitMs: number,
): Promise<Option.Option<number | undefined>> {
  const read = await readShellJob(runnerOn(instance), jobId, { cursor: PAST_THE_LOG, waitMs });

  if (read.state === JOB_STATE.MISSING) {
    throw new CommandGone({ detail: "the command's job is not in the box" });
  }

  return read.state === JOB_STATE.EXITED ? Option.some(read.exitCode ?? undefined) : Option.none();
}

async function exitAwaited(
  instance: ProviderInstance,
  jobId: string,
  within: Duration.Duration,
  signal: AbortSignal,
): Promise<Option.Option<number | undefined>> {
  const until = Date.now() + Duration.toMillis(within);

  for (;;) {
    const left = Math.max(0, until - Date.now());
    const read = await abortedWith(signal, exitRead(instance, jobId, left));

    if (Option.isSome(read) || left <= MAX_LONG_POLL_MS) return read;
  }
}

async function outputRead(
  handle: ProcessHandle,
): Promise<{ readonly stdout: string; readonly stderr: string }> {
  const { stdout, stderr } = await handle.status().catch(goneIfMissing);

  return { stdout, stderr };
}

function processOf(instance: ProviderInstance, handle: ProcessHandle): NativeProcess {
  return {
    id: handle.jobId,
    ended: async (within, signal) => {
      await goneIfUnrecorded(instance, handle.jobId);

      return exitAwaited(instance, handle.jobId, within, signal);
    },
    output: () => outputRead(handle),
    signaled: (sent) => signalSent(instance, handle, sent),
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

function directOptions(ask: DetachedCommandAsk, within: Duration.Duration): RunCommandOptions {
  const env = outerEnv(ask);
  const timeoutMs = Duration.toMillis(Duration.sum(within, NATIVE_BACKSTOP));

  return {
    ...(runsInPlace(ask) && ask.cwd !== undefined ? { cwd: ask.cwd } : undefined),
    ...(env !== undefined ? { env: { ...env } } : undefined),
    ...(Number.isFinite(timeoutMs) ? { timeout: Math.max(1, Math.ceil(timeoutMs)) } : undefined),
  };
}

function started(instance: ProviderInstance, ask: DetachedCommandAsk): Promise<NativeProcess> {
  return startShellProcess(
    launchedWith(instance, outerEnv(ask)),
    commandLine(commandWords(ask)),
    jobOptions(ask),
  ).then((handle) => processOf(instance, handle));
}

async function ranDirect(
  instance: ProviderInstance,
  ask: DetachedCommandAsk,
  within: Duration.Duration,
): Promise<NativeProcess> {
  const state = { stdout: "", stderr: "", stopped: false };

  const completed = instance
    .runCommand(commandLine(commandWords(ask)), directOptions(ask, within))
    .then((result) => {
      state.stdout = result.stdout;
      state.stderr = result.stderr;

      return Option.some<number | undefined>(result.exitCode);
    });

  void completed.catch(() => undefined);

  return {
    id: "",
    ended: (waitWithin, signal) => {
      if (state.stopped) return Promise.resolve(Option.some(undefined));

      return Duration.isZero(waitWithin)
        ? Promise.race([completed, Promise.resolve(Option.none<number | undefined>())])
        : abortedWith(signal, completed);
    },
    output: () => Promise.resolve({ stdout: state.stdout, stderr: state.stderr }),
    signaled: () => {
      state.stopped = true;

      return Promise.resolve();
    },
    stdin: undefined,
    released: () => undefined,
  };
}

async function attached(instance: ProviderInstance, id: string): Promise<NativeProcess> {
  if (!SHELL_TIER_JOB_ID.test(id)) {
    throw new CommandGone({ detail: "the command id names no shell-tier job" });
  }

  return processOf(instance, attachShellProcess(runnerOn(instance), id, { stdin: true }));
}

export const SHELL_TIER_COMMANDS: NativeCommands = {
  stdin: true,
  run: (instance, { ask, within }) => ranDirect(instance, { ...ask, sudo: false }, within),
  start: (instance, ask) => started(instance, ask),
  attach: (instance, id) => attached(instance, id),
};
