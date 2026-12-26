import { AGENT_USER, CLAUDE_CODE_PIN } from "@repo/agent-runner/pins";
import {
  PROVIDER_KEY_BOUNDS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { Effect, Option, Redacted } from "effect";
import { claudeUsagePrefetched, saveClaudeSetupToken } from "./claude-setup-token.js";
import { loginOutputRead, sandboxPlanLogin } from "./sandbox-plan-login.js";

const HOME = `/home/${AGENT_USER}`;

const OUTPUT = `${HOME}/claude-login.out`;

const TERMINAL = "stty cols 4096 rows 50";

const SIGN_IN_ADDRESS =
  /https:\/\/claude\.(?:ai|com)\/[^\s\p{Cc}]*oauth\/authorize\?[^\s\p{Cc}]+(?=[\s\p{Cc}])/u;

const SETUP_TOKEN = /sk-ant-oat[\w-]+(?=[\s\p{Cc}])/u;

const CODE_REFUSED = /OAuth error:|doesn't look like the full code/u;

const COLUMN_MOVE = /\p{Cc}\[\d+G/gu;

const PASTE = { OPEN: "\u001b[200~", CLOSE: "\u001b[201~" } as const;

export const claudePlanLogin = /* @__PURE__ */ sandboxPlanLogin({
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  planName: "Claude plan",
  program: "claude",
  box: { label: "claude-login-", purpose: "claude-plan-login" },
  output: OUTPUT,
  command: {
    script: `exec script -qefc '${TERMINAL}; exec ${CLAUDE_CODE_PIN.LINK} setup-token' /dev/null`,
    cwd: HOME,
    env: {
      HOME,
      USER: AGENT_USER,
      LOGNAME: AGENT_USER,
      TERM: "xterm-256color",
      BROWSER: "/bin/true",
      DISABLE_AUTOUPDATER: "1",
    },
  },
  addressIn: (printed) => Option.fromNullishOr(SIGN_IN_ADDRESS.exec(printed)?.[0]),
  typed: (code) => `${PASTE.OPEN}${code}${PASTE.CLOSE}\r`,
  signIn: (sandboxName) =>
    Effect.map(loginOutputRead(sandboxName, OUTPUT), (printed) => ({
      credential: Option.fromNullishOr(SETUP_TOKEN.exec(printed)?.[0]).pipe(
        Option.filter((token) => token.length >= PROVIDER_KEY_BOUNDS.MIN_KEY_CHARS),
        Option.map(Redacted.make),
      ),
      refused: CODE_REFUSED.test(printed.replace(COLUMN_MOVE, " ")),
    })),
  saved: (token, save) => saveClaudeSetupToken({ ...save, token }),
  firstUsage: ({ userId, workspaceId, subscriptionId }) =>
    claudeUsagePrefetched(userId, workspaceId, subscriptionId),
});
