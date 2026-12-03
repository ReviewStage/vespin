import { LIMIT_REACHED_WORDS } from "./agent-failure-words.js";
import { harnessNameOf } from "./agent-runtime-models.js";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "./agent-view.js";
import { LOCAL_AGENT_REFUSAL, type LocalAgentRefusal, type RefusedDevice } from "./agent-wire.js";
import { BILLING_REFUSAL, type BillingRefusal } from "./billing-refusal-wire.js";
import { DEVICE_PLATFORM, type DevicePlatform } from "./device-agent-wire.js";
import { devicePlatformOf } from "./device-platform.js";
import type { ModelProvider } from "./models-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import type { RepositoryUnreached } from "./repository-reach-wire.js";

const START_NEEDS_REPOSITORY = "Choose a repository";

export const REPOSITORY_UNREACHED_NOTE = `${PRODUCT_NAME} cannot reach this task's repository on GitHub.`;

export const DEFAULT_SAVE_FAILED_NOTE = "The default could not be saved. Try again.";

export const NOT_HEARD_BACK = "No answer came back.";

export const SHARED_FAILURE_NOTE = {
  [AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]: REPOSITORY_UNREACHED_NOTE,
  [AGENT_CALL_FAILURE.GITHUB_UNANSWERED]: "GitHub didn't answer.",
  [AGENT_CALL_FAILURE.MESSAGE_TOO_LONG]: "That message is too long.",
  [AGENT_CALL_FAILURE.AGENT_NOT_READY]: "The agent is still starting. Try again in a moment.",
  [AGENT_CALL_FAILURE.NOT_PERMITTED]: "Only the member who started this agent can do this.",
  [AGENT_CALL_FAILURE.NATIVE_AGENT_NOT_HERE]: "This agent cannot be reached from here yet.",
  [AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT]:
    "The plan paying for this agent is signed out. Its starter connects it again in Settings.",
  [AGENT_CALL_FAILURE.AGENT_PLAN_UNREACHABLE]:
    "The plan's provider didn't answer. Try again in a moment.",
  [AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED]: LIMIT_REACHED_WORDS,
  [AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE]:
    "The plan paying for this agent isn't eligible to run it.",
} as const;

const START_RETIRED = "This agent has ended. Start a new one.";

const MESSAGE_RETIRED = "This agent has ended. Continue in a new one.";

export const HOST_REMOVED =
  "This machine was removed. Start a new agent in the cloud or add it again.";

export const MESSAGE_NOT_SENT = "The message could not be sent.";

export const STOP_FAILED = "The agent could not be stopped. Try again.";

export const ARCHIVE_FAILED = "The agent could not be archived.";

export const UNARCHIVE_FAILED = "The agent could not be unarchived.";

export const RENAME_FAILED = "The agent could not be renamed.";

export const PIN_FAILED = {
  PIN: "The agent could not be pinned.",
  UNPIN: "The agent could not be unpinned.",
} as const;

export const ARCHIVE_NOT_READY = "The agent is still starting its turn. Try again in a moment.";

export const DELETE_FAILED = "The agent could not be deleted. Try again.";

export const CLEAR_FAILED = "A new session could not be started. Try again once the agent is idle.";

export const STOP_NOTHING_YET = "There's nothing to stop yet. Try again once the agent is working.";

export interface RefusedCall {
  readonly failure: AgentCallFailure;
  readonly unreached?: RepositoryUnreached | undefined;
  readonly resetsAt?: number | undefined;
  readonly provider?: ModelProvider | undefined;
  readonly localAgentRefusal?: LocalAgentRefusal | undefined;
  readonly refusedDevice?: RefusedDevice | undefined;
  readonly billingRefusal?: BillingRefusal | undefined;
  readonly billingManager?: boolean | undefined;
}

export interface RefusingDevice {
  readonly name: string;
  readonly platform?: DevicePlatform | undefined;
  readonly owner?: string | undefined;
}

const UNNAMED_DEVICE = "Your device";

const RUN_IN_CLOUD = "or start it in the cloud";

const DEVICE_WAKE = {
  [DEVICE_PLATFORM.DARWIN]: "Wake it and log in on it",
  [DEVICE_PLATFORM.LINUX]: "Check that it's on, connected, and running vespin-host",
} as const satisfies Record<DevicePlatform, string>;

export function localAgentRefusalWords(
  refusal: LocalAgentRefusal | undefined,
  device: RefusingDevice | undefined,
): string {
  const name = device?.name ?? UNNAMED_DEVICE;

  switch (refusal) {
    case LOCAL_AGENT_REFUSAL.MAC_AWAY:
      return `${name} is offline, so this agent can't start there. ${DEVICE_WAKE[devicePlatformOf(device ?? {})]}, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.CODEX:
      return `${name} can't run Codex agents yet. Wait for its Codex download to finish, choose a Claude model, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.CURSOR:
      return `${name} can't run Cursor agents. Update its host if it's a Mac, choose a Claude or Codex model, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.NO_HARNESS:
      return `${name} can't run this model's agents. Choose a Claude or Codex model, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.PREPARING:
      return `${name} is still getting ready for local agents. Try again in a few minutes.`;
    case LOCAL_AGENT_REFUSAL.SETUP_FAILED:
      return `${name} couldn't set up local agents. Try again in a few minutes, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.NOT_OWNER:
      return `This task runs on ${device?.name ?? "another member's device"}. Only ${device?.owner ?? "its owner"} can start agents on it.`;
    case LOCAL_AGENT_REFUSAL.GITHUB_SIGN_IN:
      return `${name} runs an older vespin-host, which can't work in a repository on its own GitHub sign-in. Update its host, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.PERMISSION_MODES:
      return `${name} runs an older version of ${PRODUCT_NAME}, which would run this agent without asking. Update ${PRODUCT_NAME} on this machine to use Ask for approval, or switch this agent to Full access.`;
    case undefined:
      return `${name} couldn't take this agent. Try again, ${RUN_IN_CLOUD}.`;
  }
}

export function deviceAwayWords(device: RefusingDevice | undefined): string {
  return `${device?.name ?? UNNAMED_DEVICE} is offline. Unpushed changes stay on it.`;
}

export const ACTION = { START: "start an agent", MESSAGE: "message this agent" } as const;

export function credentialMissingWords(
  provider: ModelProvider | undefined,
  action: (typeof ACTION)[keyof typeof ACTION],
): string {
  const harness = provider === undefined ? "Claude or Codex" : harnessNameOf(provider);

  return `Connect ${harness} in Settings to ${action}.`;
}

export function keyUnreadableWords(action: (typeof ACTION)[keyof typeof ACTION]): string {
  return `Your saved API key can't be read. Save it again in Settings to ${action}.`;
}

const BILLING_REQUIRED_WORDS = {
  [BILLING_REFUSAL.SET_UP]: {
    manager:
      "This workspace has used its free cloud usage for the month, so set up billing to start more cloud agents.",
    member:
      "This workspace has used its free cloud usage for the month, so an owner or admin needs to set up billing to start more cloud agents.",
  },
  [BILLING_REFUSAL.BLOCKED]: {
    manager:
      "This workspace's last payment failed, so update its card in Manage billing to start cloud agents again.",
    member:
      "This workspace's last payment failed, so an owner or admin needs to update its card to start cloud agents again.",
  },
} as const satisfies Record<BillingRefusal, { manager: string; member: string }>;

export function billingRequiredWords(
  refusal: BillingRefusal | undefined,
  manager: boolean | undefined,
): string {
  const words = BILLING_REQUIRED_WORDS[refusal ?? BILLING_REFUSAL.SET_UP];

  return manager === true ? words.manager : words.member;
}

export function managerCreateRefusalWords(failure: AgentCallFailure): string | undefined {
  return failure === AGENT_CALL_FAILURE.NOT_FOUND ? "This workspace can't be reached." : undefined;
}

export function startFailureWords(failure: AgentCallFailure): string {
  switch (failure) {
    case AGENT_CALL_FAILURE.NO_REPOSITORY:
      return START_NEEDS_REPOSITORY;
    case AGENT_CALL_FAILURE.INVALID_CHOICE:
      return "That model isn't offered any more. Choose another.";
    case AGENT_CALL_FAILURE.NOT_FOUND:
      return "This task no longer exists.";
    case AGENT_CALL_FAILURE.UNANSWERED:
    case AGENT_CALL_FAILURE.OPENAI_KEY_MISSING:
    case AGENT_CALL_FAILURE.QUOTA_EXHAUSTED:
    case AGENT_CALL_FAILURE.UPSTREAM_ERROR:
    case AGENT_CALL_FAILURE.PERMISSION_MODE_REFUSED:
    case AGENT_CALL_FAILURE.CHECKOUT_SNAPSHOT_MISSING:
      return "The agent could not be started.";
    case AGENT_CALL_FAILURE.AGENT_RETIRED:
      return START_RETIRED;
    case AGENT_CALL_FAILURE.DEVICE_REMOVED:
      return HOST_REMOVED;
    case AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE:
    case AGENT_CALL_FAILURE.GITHUB_UNANSWERED:
    case AGENT_CALL_FAILURE.MESSAGE_TOO_LONG:
    case AGENT_CALL_FAILURE.AGENT_NOT_READY:
    case AGENT_CALL_FAILURE.NOT_PERMITTED:
    case AGENT_CALL_FAILURE.NATIVE_AGENT_NOT_HERE:
    case AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT:
    case AGENT_CALL_FAILURE.AGENT_PLAN_UNREACHABLE:
    case AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED:
    case AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE:
      return SHARED_FAILURE_NOTE[failure];
    case AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING:
      return credentialMissingWords(undefined, ACTION.START);
    case AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE:
      return keyUnreadableWords(ACTION.START);
    case AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED:
      return localAgentRefusalWords(undefined, undefined);
    case AGENT_CALL_FAILURE.BILLING_REQUIRED:
      return billingRequiredWords(undefined, undefined);
  }
}

const MODEL_CHANGE_FAILED = "The model could not be changed. Try again.";

export function chooseFailureNote(failure: AgentCallFailure): string {
  switch (failure) {
    case AGENT_CALL_FAILURE.NOT_FOUND:
      return "This agent no longer exists.";
    case AGENT_CALL_FAILURE.INVALID_CHOICE:
      return "That model isn't offered any more. Choose another.";
    case AGENT_CALL_FAILURE.UNANSWERED:
    case AGENT_CALL_FAILURE.OPENAI_KEY_MISSING:
    case AGENT_CALL_FAILURE.QUOTA_EXHAUSTED:
    case AGENT_CALL_FAILURE.UPSTREAM_ERROR:
    case AGENT_CALL_FAILURE.NO_REPOSITORY:
    case AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE:
    case AGENT_CALL_FAILURE.GITHUB_UNANSWERED:
    case AGENT_CALL_FAILURE.MESSAGE_TOO_LONG:
    case AGENT_CALL_FAILURE.AGENT_NOT_READY:
    case AGENT_CALL_FAILURE.AGENT_RETIRED:
    case AGENT_CALL_FAILURE.DEVICE_REMOVED:
    case AGENT_CALL_FAILURE.NOT_PERMITTED:
    case AGENT_CALL_FAILURE.NATIVE_AGENT_NOT_HERE:
    case AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT:
    case AGENT_CALL_FAILURE.AGENT_PLAN_UNREACHABLE:
    case AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED:
    case AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE:
    case AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING:
    case AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE:
    case AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED:
    case AGENT_CALL_FAILURE.PERMISSION_MODE_REFUSED:
    case AGENT_CALL_FAILURE.BILLING_REQUIRED:
    case AGENT_CALL_FAILURE.CHECKOUT_SNAPSHOT_MISSING:
      return MODEL_CHANGE_FAILED;
  }
}

const FILES_NOT_RESTORED =
  "The agent's files could not be restored: no snapshot of them stands for this point. Nothing was rewound.";

export function messageFailureWords(failure: AgentCallFailure): string {
  switch (failure) {
    case AGENT_CALL_FAILURE.NOT_FOUND:
      return "This agent no longer exists.";
    case AGENT_CALL_FAILURE.NO_REPOSITORY:
    case AGENT_CALL_FAILURE.INVALID_CHOICE:
    case AGENT_CALL_FAILURE.OPENAI_KEY_MISSING:
    case AGENT_CALL_FAILURE.QUOTA_EXHAUSTED:
    case AGENT_CALL_FAILURE.UPSTREAM_ERROR:
    case AGENT_CALL_FAILURE.BILLING_REQUIRED:
      return `${MESSAGE_NOT_SENT} Try again.`;
    case AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED:
      return localAgentRefusalWords(LOCAL_AGENT_REFUSAL.MAC_AWAY, undefined);
    case AGENT_CALL_FAILURE.UNANSWERED:
    case AGENT_CALL_FAILURE.PERMISSION_MODE_REFUSED:
      return `${NOT_HEARD_BACK} Try again.`;
    case AGENT_CALL_FAILURE.AGENT_RETIRED:
      return MESSAGE_RETIRED;
    case AGENT_CALL_FAILURE.DEVICE_REMOVED:
      return HOST_REMOVED;
    case AGENT_CALL_FAILURE.CHECKOUT_SNAPSHOT_MISSING:
      return FILES_NOT_RESTORED;
    case AGENT_CALL_FAILURE.GITHUB_UNANSWERED:
      return `${SHARED_FAILURE_NOTE[failure]} Try again.`;
    case AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE:
    case AGENT_CALL_FAILURE.MESSAGE_TOO_LONG:
    case AGENT_CALL_FAILURE.AGENT_NOT_READY:
    case AGENT_CALL_FAILURE.NOT_PERMITTED:
    case AGENT_CALL_FAILURE.NATIVE_AGENT_NOT_HERE:
    case AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT:
    case AGENT_CALL_FAILURE.AGENT_PLAN_UNREACHABLE:
    case AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED:
    case AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE:
      return SHARED_FAILURE_NOTE[failure];
    case AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING:
      return credentialMissingWords(undefined, ACTION.MESSAGE);
    case AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE:
      return keyUnreadableWords(ACTION.MESSAGE);
  }
}
