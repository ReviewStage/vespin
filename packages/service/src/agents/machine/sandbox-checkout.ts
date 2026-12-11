import { AGENT_USER } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import type { CommandAsk, CommandRun, SandboxRunning, SandboxService } from "@repo/sandbox";
import { Context, Effect, Option, Tracer } from "effect";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import type {
  RepositoryFirewall,
  RepositorySandbox,
  SandboxRunOptions,
} from "../repository-shell.js";
import {
  type FirewallSession,
  type FirewallSources,
  sandboxFirewall,
} from "../sandbox-firewall.js";

const WORKSPACE = REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE;

const SEED = REPOSITORY_SANDBOX_CONTRACT.PATH.SEED;

function foldersToAgent(root: string): readonly string[] {
  return [
    `for folder in ${root}/*; do`,
    `  if [ ! -e "$folder" ] || [ -L "$folder" ] || [ "$folder" = ${root}/lost+found ] || [ "$(stat -c %U "$folder")" = ${AGENT_USER} ]; then continue; fi`,
    `  if find "$folder" -xdev -mindepth 1 ! -user ${AGENT_USER} -exec chown -h ${AGENT_USER} {} +; then chown -h ${AGENT_USER} "$folder"; else echo "$folder was not wholly handed to ${AGENT_USER}" >&2; fi`,
    "done",
  ];
}

export const WORKSPACE_TO_AGENT: CommandAsk = {
  command: "sudo",
  args: [
    "-n",
    "bash",
    "-c",
    [
      "set -e",
      `chown ${AGENT_USER} ${WORKSPACE}`,
      "git config --system --add safe.directory '*'",
      ...foldersToAgent(WORKSPACE),
      `if mountpoint -q ${SEED}; then`,
      `  chown ${AGENT_USER} ${SEED}`,
      ...foldersToAgent(SEED),
      "fi",
    ].join("\n"),
  ],
};

export const handoverWarned = (ran: CommandRun) =>
  ran.stderr.trim() === ""
    ? Effect.void
    : Effect.logWarning(
        `a sandbox's workspace was not wholly handed to its agent: ${ran.stderr.trim()}`,
      );

function asAgent(ask: SandboxRunOptions): CommandAsk {
  const names = Object.keys(ask.env ?? {});

  return {
    command: "sudo",
    args: [
      "-n",
      "-u",
      AGENT_USER,
      ...(names.length === 0 ? [] : [`--preserve-env=${names.join(",")}`]),
      "--",
      "bash",
      "-c",
      ask.command,
    ],
    ...(ask.workingDirectory === undefined ? undefined : { cwd: ask.workingDirectory }),
    ...(ask.env === undefined ? undefined : { env: ask.env }),
  };
}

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
        Effect.map(api.run(place, asAgent(ask)), (ran) => ({
          exitCode: ran.exitCode,
          stdout: ran.stdout,
          stderr: ran.stderr,
        })),
      ),
    firewall,
  };
}
