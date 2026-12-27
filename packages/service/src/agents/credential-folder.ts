import { AGENT_USER } from "@repo/agent-runner/pins";
import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import {
  type CommandAsk,
  type CommandRun,
  SANDBOX_GIT_CREDENTIAL,
  type SandboxError,
  type SandboxService,
  type SandboxTarget,
  SandboxUnavailable,
  scrubbedOutput,
} from "@repo/sandbox";
import { Duration, Effect } from "effect";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";

const MEMORY = { FOLDER: "/run/vespin/credentials", SIZE: "128m" } as const;

const STAGING_FOLDER = { MEMORY: "/dev/shm", HOST: "/tmp" } as const;

const SWAP_LINE = "^[^#[:space:]]+[[:space:]]+[^[:space:]]+[[:space:]]+swap[[:space:]]";

const SWAPPING = 'swapping() { [ "$(wc -l < /proc/swaps)" -gt 1 ]; }';

const LOCKED = ['install -d -m 0755 "$(dirname "$folder")"', 'exec 9> "$folder.lock"', "flock 9"];

const READY_SCRIPT = [
  "set -eu",
  'folder="$1"; shift',
  ...LOCKED,
  "if [ -d /etc/instabox ]; then touch /etc/instabox/no-swap; fi",
  `if [ -f /etc/fstab ] && grep -Eq '${SWAP_LINE}' /etc/fstab; then sed -Ei '/${SWAP_LINE}/d' /etc/fstab; fi`,
  SWAPPING,
  "if swapping; then swapoff -a; fi",
  "if swapping; then echo 'swap is still on' >&2; exit 1; fi",
  'if ! mountpoint -q "$folder"; then',
  '  install -d -m 0711 "$folder"',
  `  mount -t tmpfs -o nosuid,nodev,noexec,mode=0711,size=${MEMORY.SIZE} vespin-credentials "$folder"`,
  "fi",
  `if [ -d ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE} ]; then chown "$1" ${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}; fi`,
  'for user in "$@"; do install -d -o "$user" -m 0700 "$folder/$user"; done',
].join("\n");

const NOT_READY_EXIT = 97;

const READY_TAKES = Duration.minutes(1);

const COMMAND_TAKES = Duration.minutes(1);

const NOT_IN_MEMORY = "the sandbox could not keep credentials in memory";

const READIED_FIRST = [
  'ready="$1" folder="$2" agent="$3"; shift 3',
  `sudo -n bash -c "$ready" credential-folder "$folder" "$agent" "$(id -un)" < /dev/null || { echo '${NOT_IN_MEMORY}' >&2; exit ${NOT_READY_EXIT}; }`,
  'exec "$@"',
].join("\n");

const STDERR_CHARS = 500;

const HELD: unique symbol = Symbol("SecretEnv");

export interface SecretEnv {
  readonly names: readonly string[];
  readonly [HELD]: Readonly<Record<string, string>>;
}

export function secretEnv(held: Readonly<Record<string, string>>): SecretEnv {
  return { names: Object.keys(held), [HELD]: held };
}

export interface CredentialFolder {
  readonly inMemory: boolean;
  readonly agentHome: string;
  readonly homes: string;
  readonly runnerEnv: Readonly<Record<string, string>>;
  readonly opened: (env: SecretEnv | undefined) => Readonly<Record<string, string>>;
}

const opened: CredentialFolder["opened"] = (env) => env?.[HELD] ?? {};

const AGENT_MEMORY_HOME = `${MEMORY.FOLDER}/${AGENT_USER}`;

const IN_MEMORY: CredentialFolder = {
  inMemory: true,
  agentHome: AGENT_MEMORY_HOME,
  homes: MEMORY.FOLDER,
  runnerEnv: { [RUNNER_ENV.CREDENTIAL_HOME]: AGENT_MEMORY_HOME },
  opened,
};

const ON_HOST: CredentialFolder = {
  inMemory: false,
  agentHome: `/home/${AGENT_USER}`,
  homes: "",
  runnerEnv: {},
  opened,
};

export const OWN_MEMORY_HOME = `${MEMORY.FOLDER}/$(id -un)`;

export const memoryPathsOf = (name: string): readonly string[] => [
  `${MEMORY.FOLDER}/*/${name}`,
  `${STAGING_FOLDER.MEMORY}/${name}`,
];

type CredentialKeeping = Pick<SandboxService, "gitCredential">;

const keepsInMemory = (api: CredentialKeeping) =>
  api.gitCredential !== SANDBOX_GIT_CREDENTIAL.HEADER_FILE;

export const credentialStagingFolder = (api: CredentialKeeping) =>
  keepsInMemory(api) ? STAGING_FOLDER.MEMORY : STAGING_FOLDER.HOST;

export function withCredentialFolder<A extends CommandAsk>(
  api: CredentialKeeping,
  ask: (folder: CredentialFolder) => A,
): A {
  if (!keepsInMemory(api)) return ask(ON_HOST);
  const asked = ask(IN_MEMORY);

  return {
    ...asked,
    within: Duration.sum(asked.within ?? COMMAND_TAKES, READY_TAKES),
    command: "bash",
    args: [
      "-c",
      READIED_FIRST,
      "credential-folder",
      READY_SCRIPT,
      MEMORY.FOLDER,
      AGENT_USER,
      asked.command,
      ...asked.args,
    ],
  };
}

const RESTARTED_MARK = "/var/lib/vespin/restarted-without-swap";

const RESTART_SCRIPT = [
  "set -eu",
  'folder="$1"',
  ...LOCKED,
  SWAPPING,
  "swapping",
  `mkdir -p "$(dirname ${RESTARTED_MARK})"`,
  `mkdir ${RESTARTED_MARK}`,
  "sync",
  "setsid bash -c 'sleep 1; systemctl reboot' > /dev/null 2>&1 < /dev/null &",
].join("\n");

const restartedWithoutSwap = (api: SandboxService, place: SandboxTarget) =>
  api
    .run(place, {
      command: "sudo",
      args: ["-n", "bash", "-c", RESTART_SCRIPT, "restart", MEMORY.FOLDER],
    })
    .pipe(
      Effect.flatMap((ran) =>
        ran.exitCode === 0
          ? Effect.logWarning("a sandbox was restarted to turn its swap off")
          : Effect.void,
      ),
    );

const ranOnceReady = (
  api: SandboxService,
  place: SandboxTarget,
  ask: (folder: CredentialFolder) => CommandAsk,
  notReady: Effect.Effect<void, SandboxError>,
): Effect.Effect<CommandRun, SandboxError> =>
  Effect.flatMap(api.run(place, withCredentialFolder(api, ask)), (ran) =>
    ran.exitCode === NOT_READY_EXIT
      ? Effect.logWarning(
          `${NOT_IN_MEMORY}: ${scrubbedOutput(ran.stderr).slice(-STDERR_CHARS)}`,
        ).pipe(
          Effect.andThen(notReady),
          Effect.andThen(
            Effect.fail(new SandboxUnavailable({ retryable: true, detail: NOT_IN_MEMORY })),
          ),
        )
      : Effect.succeed(ran),
  );

export const ranWithCredentialFolder = (
  api: SandboxService,
  place: SandboxTarget,
  ask: (folder: CredentialFolder) => CommandAsk,
) => ranOnceReady(api, place, ask, Effect.void);

export interface ReadiedFolder {
  readonly stage: (
    files: Parameters<SandboxService["writeFiles"]>[1],
  ) => Effect.Effect<void, SandboxError>;
}

const readiedOn = (api: SandboxService, place: SandboxTarget): ReadiedFolder => ({
  stage: (files) => api.writeFiles(place, files),
});

export const ranReadyingFolder = (api: SandboxService, place: SandboxTarget, ask: CommandAsk) =>
  Effect.map(
    ranWithCredentialFolder(api, place, () => ask),
    (ran) => ({ ran, readied: readiedOn(api, place) }),
  );

export const folderReadied = (
  api: SandboxService,
  place: SandboxTarget,
): Effect.Effect<ReadiedFolder, SandboxError> =>
  keepsInMemory(api)
    ? Effect.map(
        ranReadyingFolder(api, place, { command: "true", args: [] }),
        ({ readied }) => readied,
      )
    : Effect.succeed(readiedOn(api, place));

export const ranBeforeRunner = (
  api: SandboxService,
  place: SandboxTarget,
  ask: (folder: CredentialFolder) => CommandAsk,
) => ranOnceReady(api, place, ask, restartedWithoutSwap(api, place));

export const folderReadyBeforeRunner = (api: SandboxService, place: SandboxTarget) =>
  keepsInMemory(api)
    ? Effect.asVoid(ranBeforeRunner(api, place, () => ({ command: "true", args: [] })))
    : Effect.void;
