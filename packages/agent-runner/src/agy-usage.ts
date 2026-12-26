import { Duration, Effect, Option, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { AGY_USAGE_ARGS, agyUsageWindows } from "./agy-usage-windows.js";
import { AGY_PIN } from "./pins.js";

const READ_TIMEOUT = Duration.seconds(15);

const usageOutput = Effect.fnUntraced(function* (
  executable: string,
  env: Readonly<Record<string, string | undefined>>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const handle = yield* spawner.spawn(
    ChildProcess.make(executable, [...AGY_USAGE_ARGS], { env, extendEnv: false }),
  );

  const [stdout, , code] = yield* Effect.all(
    [
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.runDrain(handle.stderr),
      handle.exitCode,
    ],
    { concurrency: "unbounded" },
  );

  return code === 0 ? stdout : undefined;
});

export const readAgyUsage = Effect.fn("agent-runner/gemini/readAgyUsage")(function* (
  executable: string,
  env: Readonly<Record<string, string | undefined>>,
) {
  const output = yield* Effect.scoped(usageOutput(executable, env)).pipe(
    Effect.timeoutOption(READ_TIMEOUT),
    Effect.map(Option.getOrUndefined),
    Effect.orElseSucceed(() => undefined),
  );

  if (output === undefined) {
    yield* Effect.logWarning(`agent-runner: agy ${AGY_PIN.VERSION} answered no usage`);

    return undefined;
  }

  const windows = agyUsageWindows(output);

  if (windows === undefined) {
    yield* Effect.logWarning(`agent-runner: agy ${AGY_PIN.VERSION}'s usage was unreadable`);

    return undefined;
  }

  return windows;
});
