import type { DatabaseServices } from "@repo/database/core/query";
import type { SandboxRunning, SandboxService } from "@repo/sandbox";
import { Context, Effect, Option, Tracer } from "effect";
import type { RepositoryFirewall, RepositorySandbox } from "../repository-shell.js";
import {
  type FirewallSession,
  type FirewallSources,
  sandboxFirewall,
} from "../sandbox-firewall.js";

export type SandboxRunner = <A, E>(effect: Effect.Effect<A, E>) => Promise<A>;

export function firewallSessionOf(place: SandboxRunning, userId: string): FirewallSession {
  return { userId, name: place.name, sandboxSessionId: place.running };
}

export function runUnder<A, E>(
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

function servicesOf(context: Context.Context<DatabaseServices>): Context.Context<DatabaseServices> {
  return Context.omit(Tracer.ParentSpan)(context);
}

export function repositoryFirewallOver(
  api: SandboxService,
  context: Context.Context<DatabaseServices>,
  session: FirewallSession,
  beside: FirewallSources,
  carries?: string,
): RepositoryFirewall {
  const firewall = sandboxFirewall(api);

  return {
    write: (sources) =>
      Effect.provideContext(
        firewall.write(session, { ...beside, ...sources }),
        servicesOf(context),
      ),
    ...(carries === undefined ? undefined : { carries }),
  };
}

export function repositorySandboxOver(
  api: SandboxService,
  place: SandboxRunning,
  run: SandboxRunner,
  firewall: RepositoryFirewall,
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
          }),
          (ran) => ({ exitCode: ran.exitCode, stdout: ran.stdout, stderr: ran.stderr }),
        ),
      ),
    firewall,
  };
}
