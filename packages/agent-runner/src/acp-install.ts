import { Duration, Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { AcpFailed } from "./acp.js";

const INSTALL_TIMEOUT = Duration.minutes(5);

export const installPinned = Effect.fn("agent-runner/installPinned")(function* (
  name: string,
  script: string,
  env: Readonly<Record<string, string | undefined>>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const failed = (detail: string) =>
    new AcpFailed({ detail: `${name} could not be installed: ${detail}` });

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(
        ChildProcess.make("sudo", ["-n", "sh", "-c", script], {
          env: { PATH: env.PATH },
          extendEnv: false,
        }),
      );

      const [stdout, stderr, code] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(handle.stdout)),
          Stream.mkString(Stream.decodeText(handle.stderr)),
          handle.exitCode,
        ],
        { concurrency: "unbounded" },
      );

      const path = stdout.trim().split("\n").at(-1) ?? "";

      if (code !== 0 || path === "") return yield* failed(stderr.trim() || `exit ${code}`);

      return path;
    }).pipe(
      Effect.timeoutOrElse({
        duration: INSTALL_TIMEOUT,
        orElse: () =>
          Effect.fail(failed(`it did not finish within ${Duration.format(INSTALL_TIMEOUT)}`)),
      }),
    ),
  ).pipe(Effect.catchTag("PlatformError", (error) => Effect.fail(failed(error.message))));
});
