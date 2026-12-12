import { AGENT_USER, AGY_FOLDER, AGY_PIN } from "@repo/agent-runner/pins";
import {
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  scrubbedOutput,
} from "@repo/sandbox";
import { Effect } from "effect";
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
  `${PORT_PROXY.BEARER_FILE}*`,
];

const CREDENTIALS_CLEAR_MARK = "credentials-cleared";

const CLEAR_SCRIPT = [
  "set -u",
  "gh auth logout --hostname github.com > /dev/null 2>&1",
  'for file in "$@"; do rm -f -- "$HOME"/$file || exit 1; done',
  'for file in "$@"; do for left in "$HOME"/$file; do [ ! -e "$left" ] || exit 1; done; done',
].join("\n");

const CLEAR_STDERR_CHARS = 500;

const NOT_CLEARED = "the sandbox's credentials were not cleared before its snapshot";

const clearAsks = [
  { command: "bash", args: ["-c", CLEAR_SCRIPT, CREDENTIALS_CLEAR_MARK, ...CREDENTIAL_FILES] },
  {
    command: "sudo",
    args: [
      "-n",
      "-u",
      AGENT_USER,
      "-H",
      "bash",
      "-c",
      CLEAR_SCRIPT,
      CREDENTIALS_CLEAR_MARK,
      ...CREDENTIAL_FILES,
    ],
  },
] as const;

export const credentialsCleared = (api: SandboxService, place: SandboxRunning) =>
  Effect.forEach(
    clearAsks,
    (ask) =>
      Effect.flatMap(api.run(place, ask), (ran) =>
        ran.exitCode === 0
          ? Effect.void
          : Effect.andThen(
              Effect.logWarning(
                `${NOT_CLEARED}: exit ${ran.exitCode}, stderr: ${scrubbedOutput(ran.stderr).slice(-CLEAR_STDERR_CHARS)}`,
              ),
              Effect.fail(new SandboxUnavailable({ retryable: true, detail: NOT_CLEARED })),
            ),
      ),
    { discard: true },
  );
