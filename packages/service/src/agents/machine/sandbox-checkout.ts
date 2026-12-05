import type { SandboxRunning, SandboxService } from "@repo/sandbox";
import { Effect, Option, type Tracer } from "effect";
import type { RepositorySandbox } from "../repository-shell.js";

export type SandboxRunner = <A, E>(effect: Effect.Effect<A, E>) => Promise<A>;

function runUnder<A, E>(
  run: SandboxRunner,
  parent: Option.Option<Tracer.AnySpan>,
  effect: Effect.Effect<A, E>,
): Promise<A> {
  return run(
    Option.match(parent, {
      onNone: () => effect,
      onSome: (span) => Effect.withParentSpan(effect, span),
    }),
  );
}

export function repositorySandboxOver(
  api: SandboxService,
  place: SandboxRunning,
  run: SandboxRunner,
): RepositorySandbox {
  return {
    run: (ask, parent) =>
      runUnder(
        run,
        Option.fromNullishOr(parent),
        Effect.map(
          api.run(place, {
            command: "bash",
            args: ["-c", ask.command],
            ...(ask.workingDirectory === undefined ? undefined : { cwd: ask.workingDirectory }),
            ...(ask.env === undefined ? undefined : { env: ask.env }),
            ...(ask.within === undefined ? undefined : { within: ask.within }),
          }),
          (ran) => ({ exitCode: ran.exitCode, stdout: ran.stdout, stderr: ran.stderr }),
        ),
      ),
  };
}
