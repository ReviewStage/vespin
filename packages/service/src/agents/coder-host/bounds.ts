import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { GITHUB_TOKEN_REFRESH } from "@repo/features/host-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Duration } from "effect";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  KEY_REFUSAL,
  type KeyRefusal,
  PLAN_REFUSAL,
  type PlanRefusal,
  RUNTIME_REFUSAL,
  type RuntimeRefusal,
} from "../sessions/agent-sessions.js";

export const CODER = {
  GITHUB_TOKEN_REFRESH,
  FALLBACK_CONTEXT_WINDOW_TOKENS: 200_000,
  COMPACTION_THRESHOLD_SHARE: 0.9,
  CLAUDE_CODE_COMPACTION_RESERVE_TOKENS: 20_000 + 13_000,
  CHECKOUT_PATH: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
  BRANCH_PREFIX: "agent/",
  MESSAGES_HOLD: Duration.seconds(20),
  MESSAGES_POLL: Duration.millis(500),
  NEWEST_PAGE: AGENT_BOUNDS.NEWEST_PAGE,
  READ_CONCURRENCY: 4,
  ACCOUNT_INBOX_POLL: Duration.seconds(2),
  TITLE_TIMEOUT: Duration.seconds(20),
  TITLE_TURNS: 3,
  PUBLISHED_TTL: Duration.seconds(30),
  PUBLISHED_ROW_FRESH: Duration.seconds(60),
  PUBLISHED_CLOSED_FRESH: Duration.minutes(10),
  STARTING_GRACE: Duration.millis(STARTING_GRACE_MILLIS),
  RUNNER_LEASE: {
    HOLD: Duration.minutes(5),
    WAIT: Duration.minutes(2),
    SEND_WAIT: Duration.seconds(20),
    POLL: Duration.millis(250),
  },
  SEND_REACH: Duration.seconds(15),
  RUNNER_WARM: Duration.minutes(30),
  RUNNER_WARM_SLACK: Duration.minutes(2),
  MANAGER_WARM: Duration.minutes(5),
  FROZEN_WARM: Duration.days(7),
  RUNNER_EXIT_READ: Duration.seconds(1),
  RUNNER_HALT: Duration.seconds(15),
  STOP_CONFIRM: Duration.seconds(10),
  RESUME_WHILE_ENDING: { SPACING: Duration.seconds(2), TRIES: 30 },
} as const;

export const CODER_REFUSAL = {
  NO_AGENT: "Not run: this conversation is no agent's.",
  NO_REPOSITORY: "Not run: the agent works in no repository.",
  FAST_ON_OWN_KEY: `Not run: Fast isn't available on your own API key; ${PRODUCT_NAME} runs Fast on its own Anthropic key alone. Choose the model with Fast off.`,
  FAST_NOT_ENABLED:
    "Not run: Fast mode isn't enabled for this Anthropic organization. Choose the model with Fast off.",
  ACCOUNT_KEY_UNREADABLE:
    "Not run: your own API key for the agent's model provider cannot be read. Replace it in Settings.",
  ACCOUNT_KEY_REFUSED:
    "Not run: the provider refused your own API key for the agent's model. Replace it in Settings.",
  ACCOUNT_KEY_NO_QUOTA:
    "Not run: the provider refused the work for your own API key's billing or quota.",
  MODEL_NOT_IN_PLAN:
    "Not run: the plan or key paying for the agent does not include its model. Choose another model.",
  MACHINE_SIGNED_OUT:
    "Not run: the agent's machine is not signed in to Claude Code or Codex, or its sign-in was refused. Sign in on that machine.",
  NOT_REACHABLE:
    "Not run: the agent's repository is not reachable through the GitHub installation connected to its task's workspace.",
  GITHUB_UNAVAILABLE: "Not run: GitHub could not be asked for the repository's credential.",
} as const;

export type CoderRefusal = (typeof CODER_REFUSAL)[keyof typeof CODER_REFUSAL];

export const HANDOVER_REFUSAL = {
  PLAN: {
    [PLAN_REFUSAL.NONE]: "Not run: no plan is connected to pay for the agent.",
    [PLAN_REFUSAL.SIGNED_OUT]: "Not run: the plan paying for the agent is signed out.",
    [PLAN_REFUSAL.UNREADABLE]: "Not run: the plan paying for the agent cannot be read.",
    [PLAN_REFUSAL.UNREACHABLE]: "Not run: the plan's provider did not answer.",
    [PLAN_REFUSAL.LIMIT_REACHED]: "Not run: the plan paying for the agent reached its usage limit.",
    [PLAN_REFUSAL.INELIGIBLE]: "Not run: the plan paying for the agent is not eligible to run it.",
  },
  KEY: {
    [KEY_REFUSAL.MISSING]: "Not run: no credential for the agent's model provider is saved.",
    [KEY_REFUSAL.UNREADABLE]: CODER_REFUSAL.ACCOUNT_KEY_UNREADABLE,
    [KEY_REFUSAL.GATEWAY_UNREACHED]:
      "Not run: your API key for the agent's model goes through a gateway this agent can't use. A cloud agent needs a gateway at a public https address on the default port. An agent in a VM on a host may also use an http gateway on that host's loopback or tailnet once the host is updated, and an agent on a Mac needs its host updated. Update the host, or change the key's gateway in Settings.",
  },
  RUNTIME: {
    [RUNTIME_REFUSAL.NOT_HERE]: "Not run: the agent cannot be reached from here yet.",
    [RUNTIME_REFUSAL.ENDED]: "Not run: the agent's session has ended.",
    [RUNTIME_REFUSAL.DEVICE_REMOVED]: "Not run: the agent's machine was removed.",
    [RUNTIME_REFUSAL.DEVICE_AWAY]: "Not run: the agent's machine is away.",
    [RUNTIME_REFUSAL.MODES_UNSUPPORTED]:
      "Not run: the agent's machine does not support permission modes.",
    [RUNTIME_REFUSAL.MODE_REFUSED]: "Not run: the agent's machine refused its permission mode.",
  },
} as const satisfies {
  readonly PLAN: Record<PlanRefusal, string>;
  readonly KEY: Record<KeyRefusal, string>;
  readonly RUNTIME: Record<RuntimeRefusal, string>;
};

export function isAgentBranch(branch: string): boolean {
  return branch.startsWith(CODER.BRANCH_PREFIX);
}
