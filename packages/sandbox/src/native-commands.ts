import type { ProviderInstance } from "computesdk";
import { Data, Duration, Option } from "effect";
import type { CommandAsk, DetachedCommandAsk } from "./vocabulary.js";

export const COMMAND_SIGNAL = {
  TERM: "SIGTERM",
  KILL: "SIGKILL",
} as const;

export type CommandSignal = (typeof COMMAND_SIGNAL)[keyof typeof COMMAND_SIGNAL];

export const BOUND_PASSED_EXIT = 124;

export const NATIVE_BACKSTOP = Duration.minutes(1);

export class CommandGone extends Data.TaggedError("CommandGone")<{
  readonly detail: string;
}> {}

export interface CommandOutput {
  readonly stdout: string;
  readonly stderr: string;
}

interface NativeStdin {
  readonly written: (bytes: Uint8Array, signal: AbortSignal) => Promise<void>;
  readonly closed: (signal: AbortSignal) => Promise<void>;
}

export interface NativeProcess {
  readonly id: string;
  readonly ended: (
    within: Duration.Duration,
    signal: AbortSignal,
  ) => Promise<Option.Option<number | undefined>>;
  readonly output: (signal: AbortSignal) => Promise<CommandOutput>;
  readonly signaled: (sent: CommandSignal, signal: AbortSignal) => Promise<void>;
  readonly stdin: NativeStdin | undefined;
  readonly released: () => void;
}

interface NativeRun {
  readonly ask: CommandAsk;
  readonly within: Duration.Duration;
}

export interface NativeCommands<Native = ProviderInstance> {
  readonly stdin: boolean;
  readonly run: (native: Native, run: NativeRun, signal: AbortSignal) => Promise<NativeProcess>;
  readonly start: (
    native: Native,
    ask: DetachedCommandAsk,
    signal: AbortSignal,
  ) => Promise<NativeProcess>;
  readonly attach: (native: Native, id: string, signal: AbortSignal) => Promise<NativeProcess>;
}

export function onInstance<Native>(commands: NativeCommands<Native>): NativeCommands {
  return {
    stdin: commands.stdin,
    run: (instance, run, signal) => commands.run(instance.getInstance(), run, signal),
    start: (instance, ask, signal) => commands.start(instance.getInstance(), ask, signal),
    attach: (instance, id, signal) => commands.attach(instance.getInstance(), id, signal),
  };
}

export function abortedWith<A>(signal: AbortSignal, work: Promise<A>): Promise<A> {
  if (signal.aborted) return Promise.reject(signal.reason);

  return new Promise<A>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export function endWithin(
  within: Duration.Duration,
  signal: AbortSignal,
  ending: (signal: AbortSignal) => Promise<number | undefined>,
): Promise<Option.Option<number | undefined>> {
  const window = AbortSignal.timeout(Duration.toMillis(within));

  return ending(AbortSignal.any([signal, window])).then(
    (exit) => Option.some(exit),
    (cause: unknown) => (window.aborted && !signal.aborted ? Option.none() : Promise.reject(cause)),
  );
}
