import { randomUUID } from "node:crypto";
import {
  type ExecProcess,
  type Sailbox,
  SailboxExecRequestNotFoundError,
  SailboxHostLostError,
} from "@sailresearch/sdk";
import { Duration } from "effect";
import { commandLine, commandWords, outerEnv, runsInPlace } from "../command-line.js";
import {
  abortedWith,
  COMMAND_SIGNAL,
  CommandGone,
  endWithin,
  NATIVE_BACKSTOP,
  type NativeCommands,
  type NativeProcess,
} from "../native-commands.js";
import type { DetachedCommandAsk } from "../vocabulary.js";

const SAIL_LAUNCH = {
  VARIABLE: "VESPIN_LAUNCH",
  UNLAUNCHED_MARKER: "vespin-launch: no command was handed to this exec",
  UNLAUNCHED_EXIT: 125,
} as const;

const LAUNCHER_SCRIPT = [
  `[ -n "\${${SAIL_LAUNCH.VARIABLE}+set}" ] || { printf '%s\\n' '${SAIL_LAUNCH.UNLAUNCHED_MARKER}' >&2; exit ${SAIL_LAUNCH.UNLAUNCHED_EXIT}; }`,
  `exec env -u ${SAIL_LAUNCH.VARIABLE} sh -c "$${SAIL_LAUNCH.VARIABLE}"`,
].join("\n");

const SAIL_LAUNCHER: readonly string[] = ["sh", "-c", LAUNCHER_SCRIPT];

function lostAsUndefined(cause: unknown): undefined {
  if (cause instanceof SailboxHostLostError) return undefined;

  throw cause;
}

function processOf(execed: ExecProcess, id: string, reattached: boolean): NativeProcess {
  let waited: Promise<Awaited<ReturnType<ExecProcess["wait"]>>> | undefined;

  const result = () => {
    waited ??= execed.wait().then((ran) => {
      if (
        reattached &&
        ran.exitCode === SAIL_LAUNCH.UNLAUNCHED_EXIT &&
        ran.stderr === `${SAIL_LAUNCH.UNLAUNCHED_MARKER}\n`
      ) {
        throw new CommandGone({ detail: "Sail started a new launcher, not the command" });
      }

      return ran;
    });

    return waited;
  };

  return {
    id,
    ended: (within, signal) =>
      endWithin(within, signal, (waiting) =>
        abortedWith(
          waiting,
          result().then((ran) => ran.exitCode, lostAsUndefined),
        ),
      ),
    output: (signal) =>
      abortedWith(
        signal,
        result().then(({ stdout, stderr }) => ({ stdout, stderr })),
      ),
    signaled: (sent) => execed.cancel({ force: sent === COMMAND_SIGNAL.KILL }),
    stdin: {
      written: (bytes) => execed.writeStdin(bytes),
      closed: () => execed.closeStdin(),
    },
    released: () => execed.close(),
  };
}

function launched(
  box: Sailbox,
  ask: DetachedCommandAsk,
  within: Duration.Duration | undefined,
): Promise<NativeProcess> {
  const id = randomUUID();

  if (ask.env !== undefined && SAIL_LAUNCH.VARIABLE in ask.env) {
    return Promise.reject(new Error(`${SAIL_LAUNCH.VARIABLE} is the Sail launcher's own variable`));
  }

  return box
    .exec(SAIL_LAUNCHER, {
      ...(runsInPlace(ask) && ask.cwd !== undefined ? { cwd: ask.cwd } : undefined),
      env: { ...outerEnv(ask), [SAIL_LAUNCH.VARIABLE]: commandLine(commandWords(ask)) },
      idempotencyKey: id,
      ...(ask.stdin === true ? { openStdin: true } : undefined),
      ...(within === undefined
        ? undefined
        : { timeoutSeconds: Math.ceil(Duration.toSeconds(Duration.sum(within, NATIVE_BACKSTOP))) }),
    })
    .then((execed) => processOf(execed, id, false));
}

export const sailCommands: NativeCommands<Sailbox> = {
  stdin: true,
  run: (box, { ask, within }) => launched(box, { ...ask, sudo: false }, within),
  start: (box, ask) => launched(box, ask, undefined),
  attach: (box, id) =>
    box.exec(SAIL_LAUNCHER, { idempotencyKey: id }).then(
      (execed) => processOf(execed, id, true),
      (cause: unknown) => {
        if (cause instanceof SailboxExecRequestNotFoundError) {
          throw new CommandGone({ detail: "Sail has no such exec" });
        }

        throw cause;
      },
    ),
};
