import { AGENT_USER, AGY_FOLDER, AGY_PIN } from "@repo/agent-runner/pins";
import {
  type CommandAsk,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  scrubbedOutput,
} from "@repo/sandbox";
import { Effect } from "effect";
import { BARRIER_HELD_EXIT, SEAL_LIFTED, SEALED } from "./credential-barrier.js";
import { OWN_MEMORY_HOME } from "./credential-folder.js";
import { GITHUB_CREDENTIAL_HOME_FILES } from "./github-credential.js";
import { PORT_PROXY } from "./sandbox-port-proxy.js";

export const AGY_SIGN_IN = {
  TOKEN: `${AGY_FOLDER.IN_HOME}/${AGY_PIN.LOGIN_FILES.TOKEN}`,
  AUTH_STATE: `${AGY_FOLDER.IN_HOME}/${AGY_PIN.LOGIN_FILES.AUTH_STATE}`,
} as const;

const GH_SIGN_IN = ".config/gh/hosts.yml";

const CREDENTIAL_FILES: readonly string[] = [
  ...GITHUB_CREDENTIAL_HOME_FILES,
  GH_SIGN_IN,
  AGY_SIGN_IN.TOKEN,
  AGY_SIGN_IN.AUTH_STATE,
  `${AGY_FOLDER.IN_HOME}/${AGY_PIN.MCP_SIGN_INS}`,
  ...AGY_PIN.PLUGIN_SIGN_INS.FILES.map((name) => `${AGY_PIN.PLUGIN_SIGN_INS.FOLDER}/${name}`),
  `${PORT_PROXY.BEARER_FILE}*`,
  `${PORT_PROXY.ROUTE_TOKEN_FILE}*`,
];

const AGY_MCP_CONFIG = `${AGY_FOLDER.CONFIG}/mcp_config.json`;

const RELAY_BEARER = "VESPIN_AGY_MCP_BEARER";

const RELAY_BEARER_CLEARED = [
  `config="$HOME/${AGY_MCP_CONFIG}"`,
  `if grep -qs ${RELAY_BEARER} "$config"; then`,
  `  jq 'del(.mcpServers[].env.${RELAY_BEARER})' "$config" > "$config.cleared" && mv -f -- "$config.cleared" "$config" || exit 1`,
  "fi",
].join("\n");

const CREDENTIALS_CLEAR_MARK = "credentials-cleared";

const CLEAR_SCRIPT = [
  "set -u",
  SEALED,
  "gh auth logout --hostname github.com > /dev/null 2>&1",
  `memory="${OWN_MEMORY_HOME}"`,
  'for file in "$@"; do rm -f -- "$HOME"/$file "$memory"/$file || exit 1; done',
  `rm -f -- "$memory/${AGY_MCP_CONFIG}" || exit 1`,
  RELAY_BEARER_CLEARED,
  'for file in "$@"; do for left in "$HOME"/$file "$memory"/$file; do [ ! -e "$left" ] || exit 1; done; done',
].join("\n");

const SUDO_LOG_CLEAR_MARK = "sudo-log-cleared";

const JOURNAL_FOLDER = { DISK: "/var/log/journal", MEMORY: "/run/log/journal" } as const;

const SUDO_LOG_CLEAR_SCRIPT = [
  "set -u",
  "disk=$1 names='*'",
  "if systemctl is-active --quiet systemd-journald 2>/dev/null; then",
  "  journalctl --relinquish-var && journalctl --rotate || exit 1",
  "  names='*@*'",
  "fi",
  'old() { find "$folder" -type f \\( -path "$disk/*" -o -name "$names" \\) "$@"; }',
  'for folder in "$@"; do',
  '  [ -e "$folder" ] || continue',
  "  old -exec shred -n 0 -z -u -- {} +",
  '  left=$(old) && [ -z "$left" ] || exit 1',
  "done",
].join("\n");

const SUDO_LOG_CLEAR: CommandAsk = {
  command: "sudo",
  args: [
    "-n",
    "bash",
    "-c",
    SUDO_LOG_CLEAR_SCRIPT,
    SUDO_LOG_CLEAR_MARK,
    JOURNAL_FOLDER.DISK,
    JOURNAL_FOLDER.MEMORY,
  ],
};

const CLEAR_STDERR_CHARS = 500;

const NOT_CLEARED = "the sandbox's credentials and system log were not cleared before its snapshot";

const BARRIER_HELD = "a credential write in the sandbox held its lock past the clear's wait";

const SEAL_LIFT_MARK = "credentials-unsealed";

const SEAL_NOT_LIFTED = "a sandbox's credential seal was not lifted";

const inBothHomes = (script: string, mark: string, args: readonly string[]) =>
  [
    { command: "bash", args: ["-c", script, mark, ...args] },
    { command: "sudo", args: ["-n", "-u", AGENT_USER, "-H", "bash", "-c", script, mark, ...args] },
  ] as const;

const notCleared = (exitCode: number, stderr: string) =>
  Effect.andThen(
    Effect.logWarning(
      `${exitCode === BARRIER_HELD_EXIT ? BARRIER_HELD : NOT_CLEARED}: exit ${exitCode}, stderr: ${scrubbedOutput(stderr).slice(-CLEAR_STDERR_CHARS)}`,
    ),
    Effect.fail(new SandboxUnavailable({ retryable: true, detail: NOT_CLEARED })),
  );

const clearedBy = (api: SandboxService, place: SandboxRunning, ask: CommandAsk) =>
  Effect.flatMap(api.run(place, ask), (ran) =>
    ran.exitCode === 0 ? Effect.void : notCleared(ran.exitCode, ran.stderr),
  );

export const sudoLogCleared = (api: SandboxService, place: SandboxRunning) =>
  clearedBy(api, place, SUDO_LOG_CLEAR);

export const credentialsCleared = (api: SandboxService, place: SandboxRunning) =>
  Effect.forEach(
    [SUDO_LOG_CLEAR, ...inBothHomes(CLEAR_SCRIPT, CREDENTIALS_CLEAR_MARK, CREDENTIAL_FILES)],
    (ask) => clearedBy(api, place, ask),
    { discard: true },
  );

const sealLifted = (api: SandboxService, place: SandboxRunning, ask: CommandAsk) =>
  Effect.flatMap(api.run(place, ask), (ran) =>
    ran.exitCode === 0
      ? Effect.void
      : Effect.andThen(
          Effect.logWarning(
            `${SEAL_NOT_LIFTED}: exit ${ran.exitCode}, stderr: ${scrubbedOutput(ran.stderr).slice(-CLEAR_STDERR_CHARS)}`,
          ),
          Effect.fail(new SandboxUnavailable({ retryable: true, detail: SEAL_NOT_LIFTED })),
        ),
  );

export const credentialsUnsealedOrFailed = (api: SandboxService, place: SandboxRunning) =>
  Effect.forEach(
    inBothHomes(SEAL_LIFTED, SEAL_LIFT_MARK, []),
    (ask) => sealLifted(api, place, ask),
    { discard: true },
  );

export const credentialsUnsealed = (api: SandboxService, place: SandboxRunning) =>
  Effect.forEach(
    inBothHomes(SEAL_LIFTED, SEAL_LIFT_MARK, []),
    (ask) =>
      sealLifted(api, place, ask).pipe(
        Effect.catch((failure) => Effect.logWarning(`${SEAL_NOT_LIFTED}: ${failure._tag}`)),
      ),
    { discard: true },
  );
