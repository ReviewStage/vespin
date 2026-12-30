import { Duration, Effect, Stream } from "effect";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

const ANSWER_WITHIN = Duration.seconds(2);

export const printed = (command: string, args: readonly string[]) =>
  Effect.scoped(
    Effect.flatMap(
      ChildProcess.make(command, [...args], {
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
      }),
      (handle) =>
        Effect.all(
          [Effect.map(handle.exitCode, Number), Stream.mkString(Stream.decodeText(handle.stdout))],
          { concurrency: 2 },
        ),
    ),
  );

export const printedInTime = (
  command: string,
  args: readonly string[],
): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
  printed(command, args).pipe(
    Effect.timeout(ANSWER_WITHIN),
    Effect.map(([code, out]) => (code === 0 ? out.trim() : "")),
    Effect.orElseSucceed(() => ""),
  );
