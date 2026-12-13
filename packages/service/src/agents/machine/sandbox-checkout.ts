import { AGENT_USER } from "@repo/agent-runner/pins";
import type { CommandAsk, CommandRun, SandboxRunning, SandboxService } from "@repo/sandbox";
import { Effect, Option, type Tracer } from "effect";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import type { RepositorySandbox, SandboxRunOptions } from "../repository-shell.js";

const WORKSPACE = REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE;

const SEED = REPOSITORY_SANDBOX_CONTRACT.PATH.SEED;

export const SAFE_DIRECTORY_DECLARED = `{ git config --system --get-all safe.directory 2>/dev/null | grep -Fxq '*' || git config --system --add safe.directory '*'; } && chmod a+r "\${GIT_CONFIG_SYSTEM:-/etc/gitconfig}"`;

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
      SAFE_DIRECTORY_DECLARED,
      ...foldersToAgent(WORKSPACE),
      `if mountpoint -q ${SEED}; then`,
      `  chown ${AGENT_USER} ${SEED}`,
      ...foldersToAgent(SEED),
      "fi",
    ].join("\n"),
  ],
};

export const WORKSPACE_OPENED_TO_AGENT: CommandAsk = {
  command: "sudo",
  args: [
    "-n",
    "bash",
    "-c",
    ["set -e", `chown ${AGENT_USER} ${WORKSPACE}`, SAFE_DIRECTORY_DECLARED].join("\n"),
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
    ...(ask.within === undefined ? undefined : { within: ask.within }),
  };
}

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
        Effect.map(api.run(place, asAgent(ask)), (ran) => ({
          exitCode: ran.exitCode,
          stdout: ran.stdout,
          stderr: ran.stderr,
        })),
      ),
  };
}
