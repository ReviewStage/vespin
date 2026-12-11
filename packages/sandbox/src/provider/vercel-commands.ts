import type { Command, Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Duration } from "effect";
import { commandWords, outerEnv, runsInPlace } from "../command-line.js";
import {
  endWithin,
  NATIVE_BACKSTOP,
  type NativeCommands,
  type NativeProcess,
} from "../native-commands.js";
import type { DetachedCommandAsk } from "../vocabulary.js";

function processOf(command: Command, stdin: boolean): NativeProcess {
  return {
    id: command.cmdId,
    ended: (within, signal) =>
      endWithin(
        within,
        signal,
        async (waiting) => (await command.wait({ signal: waiting })).exitCode ?? undefined,
      ),
    output: async (signal) => {
      const [stdout, stderr] = await Promise.all([
        command.stdout({ signal }),
        command.stderr({ signal }),
      ]);

      return { stdout, stderr };
    },
    signaled: (sent, signal) => command.kill(sent, { abortSignal: signal }),
    stdin: stdin
      ? {
          written: (bytes, signal) => command.writeStdin(bytes, { abortSignal: signal }),
          closed: (signal) => command.closeStdin({ abortSignal: signal }),
        }
      : undefined,
    released: () => undefined,
  };
}

function started(
  box: VercelSandbox,
  ask: DetachedCommandAsk,
  signal: AbortSignal,
  timeoutMs: number | undefined,
) {
  const [cmd = "", ...args] = commandWords(ask);
  const env = outerEnv(ask);
  const stdin = ask.stdin === true;

  return box
    .runCommand({
      cmd,
      args,
      ...(runsInPlace(ask) && ask.cwd !== undefined ? { cwd: ask.cwd } : undefined),
      ...(env === undefined ? undefined : { env: { ...env } }),
      detached: true,
      ...(stdin ? { stdin: true } : undefined),
      ...(timeoutMs === undefined ? undefined : { timeoutMs }),
      signal,
    })
    .then((command) => processOf(command, stdin));
}

export const vercelCommands: NativeCommands<VercelSandbox> = {
  stdin: true,
  run: (box, { ask, within }, signal) =>
    started(
      box,
      { ...ask, sudo: false },
      signal,
      Duration.toMillis(Duration.sum(within, NATIVE_BACKSTOP)),
    ),
  start: (box, ask, signal) => started(box, ask, signal, undefined),
  attach: (box, id, signal) =>
    box.getCommand(id, { signal }).then((command) => processOf(command, true)),
};
