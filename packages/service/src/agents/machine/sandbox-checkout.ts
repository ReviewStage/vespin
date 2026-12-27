import { AGENT_USER, RUNNER_DIRECTORY, RUNNER_UNIT } from "@repo/agent-runner/pins";
import type { CommandAsk, CommandRun, SandboxRunning, SandboxService } from "@repo/sandbox";
import { Duration, Effect, Option, type Tracer } from "effect";
import { agentUserCommand } from "../agent-user-command.js";
import { ranWithCredentialFolder } from "../credential-folder.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import type { RepositorySandbox, SandboxRunOptions } from "../repository-shell.js";
import { HOST_NAME_RESOLVED_FIRST } from "../sandbox-host-name.js";
import { SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";

const WORKSPACE = REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE;

const SEED = REPOSITORY_SANDBOX_CONTRACT.PATH.SEED;

const STATE_FOLDER = `${WORKSPACE}/${SANDBOX_STATE_FOLDER}`;

const STATE_FOLDER_TO_AGENT = `if [ -d ${STATE_FOLDER} ] && [ ! -L ${STATE_FOLDER} ]; then chown ${AGENT_USER} ${STATE_FOLDER}; fi`;

const COPY_FAILURES_CLEARED = `rm -rf ${WORKSPACE}/${REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT_FAILED} ${WORKSPACE}/${REPOSITORY_SANDBOX_CONTRACT.PATH.COPIES_FAILED}`;

export const SAFE_DIRECTORY_DECLARED = `{ git config --system --get-all safe.directory 2>/dev/null | grep -Fxq '*' || git config --system --add safe.directory '*'; }; chmod a+r "\${GIT_CONFIG_SYSTEM:-/etc/gitconfig}"`;

function foldersToAgent(root: string): readonly string[] {
  return [
    `for folder in ${root}/*; do`,
    `  if [ ! -e "$folder" ] || [ -L "$folder" ] || [ "$folder" = ${root}/lost+found ] || [ "$(stat -c %U "$folder")" = ${AGENT_USER} ]; then continue; fi`,
    `  if find "$folder" -xdev -mindepth 1 ! -user ${AGENT_USER} -exec chown -h ${AGENT_USER} {} +; then chown -h ${AGENT_USER} "$folder"; else echo "$folder was not wholly handed to ${AGENT_USER}" >&2; fi`,
    "done",
  ];
}

function asRoot(lines: readonly string[]): CommandAsk {
  return { command: "sudo", args: ["-n", "bash", "-c", lines.join("\n")] };
}

const TO_AGENT = [
  "set -e",
  `chown ${AGENT_USER} ${WORKSPACE}`,
  STATE_FOLDER_TO_AGENT,
  COPY_FAILURES_CLEARED,
  SAFE_DIRECTORY_DECLARED,
  ...foldersToAgent(WORKSPACE),
  `if mountpoint -q ${SEED}; then`,
  `  chown ${AGENT_USER} ${SEED}`,
  ...foldersToAgent(SEED),
  "fi",
];

export const WORKSPACE_TO_AGENT: CommandAsk = asRoot(TO_AGENT);

const RUNNER_DIGESTS_LISTED = `(cd ${RUNNER_DIRECTORY} && sudo -n -u ${AGENT_USER} sha256sum -- ${Object.values(RUNNER_UNIT).join(" ")}) 2>/dev/null || true`;

export const HOST_NAMED_HANDOVER_BOUND = Duration.seconds(65);

export const NEW_BOX_HANDOVER_SCRIPT = [HOST_NAME_RESOLVED_FIRST, ...TO_AGENT].join("\n");

export const HOST_NAMED_WORKSPACE_TO_AGENT: CommandAsk = {
  ...asRoot([HOST_NAME_RESOLVED_FIRST, ...TO_AGENT, RUNNER_DIGESTS_LISTED]),
  within: HOST_NAMED_HANDOVER_BOUND,
};

export const WORKSPACE_OPENED_TO_AGENT: CommandAsk = asRoot([
  "set -e",
  `chown ${AGENT_USER} ${WORKSPACE}`,
  STATE_FOLDER_TO_AGENT,
  COPY_FAILURES_CLEARED,
  SAFE_DIRECTORY_DECLARED,
]);

export const handoverWarned = (ran: CommandRun) =>
  ran.stderr.trim() === ""
    ? Effect.void
    : Effect.logWarning(
        `a sandbox's workspace was not wholly handed to its agent: ${ran.stderr.trim()}`,
      );

function asAgent(ask: SandboxRunOptions): CommandAsk {
  return agentUserCommand({
    command: "bash",
    args: ["-c", ask.command],
    ...(ask.workingDirectory === undefined ? undefined : { cwd: ask.workingDirectory }),
    ...(ask.env === undefined ? undefined : { env: ask.env }),
    ...(ask.within === undefined ? undefined : { within: ask.within }),
  });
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
    run: ({ secrets, ...ask }, parent) =>
      runUnder(
        run,
        Option.fromNullishOr(parent),
        secrets === undefined
          ? api.run(place, asAgent(ask))
          : ranWithCredentialFolder(api, place, (folder) =>
              asAgent({ ...ask, env: { ...ask.env, ...folder.opened(secrets) } }),
            ),
      ),
  };
}
