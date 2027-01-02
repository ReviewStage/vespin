import { BILLING_REFUSAL, type BillingRefusal } from "@repo/wire/agents";
import { Equal } from "effect";
import { LIMIT_REACHED_WORDS } from "./agent-failure-words.js";
import { harnessNameOf } from "./agent-runtime-models.js";
import { teammateStarter } from "./agent-starter.js";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "./agent-view.js";
import {
  AGENT_PAYER,
  type AgentPayer,
  type AgentRuntime,
  LOCAL_AGENT_REFUSAL,
  type LocalAgentRefusal,
  type RefusedDevice,
} from "./agent-wire.js";
import {
  DEVICE_PLATFORM,
  DEVICE_VMS_UNAVAILABLE_WHY,
  type DevicePlatform,
  type DeviceVmsUnavailable,
} from "./device-agent-wire.js";
import { devicePlatformOf } from "./device-platform.js";
import { FAILURE_REASON, type Failure } from "./failure-remedy.js";
import { planPayerOf, providerOfRuntime } from "./harness-spec.js";
import { MODEL_PROVIDERS, type ModelProvider } from "./models-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { REPOSITORY_UNREACHED, type RepositoryUnreached } from "./repository-reach-wire.js";
import type { DescriptionEditor } from "./task-wire.js";
import { dayAndTimeText } from "./time-format.js";
import { PLAN_CAPS_WORDS } from "./usage-limit-words.js";
import { ACT_UNREACHED_WORDS, orList } from "./words.js";

const START_NEEDS_REPOSITORY = "Choose a repository";

export const REPOSITORY_UNREACHED_NOTE = `${PRODUCT_NAME} cannot reach this task's repository on GitHub.`;

export const DEFAULT_SAVE_FAILED_NOTE = "The default could not be saved. Try again.";

export const NOT_HEARD_BACK = "Could not connect. Check your internet connection.";

const SHARED_FAILURE_NOTE = {
  [AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]: REPOSITORY_UNREACHED_NOTE,
  [AGENT_CALL_FAILURE.GITHUB_UNANSWERED]: "GitHub didn't answer.",
  [AGENT_CALL_FAILURE.MESSAGE_TOO_LONG]: "That message is too long.",
  [AGENT_CALL_FAILURE.AGENT_NOT_READY]: "The agent is still starting. Try again in a moment.",
  [AGENT_CALL_FAILURE.NOT_PERMITTED]: "You can't do this on this agent.",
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

const HOST_REMOVED = "This machine was removed. Start a new agent in the cloud or add it again.";

const MESSAGE_NOT_SENT = "The message could not be sent.";

const UPLOAD_NOT_KEPT = "A file you attached couldn't be uploaded. Attach it again.";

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

export const SANDBOX_RESET_FAILED = "The sandbox could not be reset. Try again.";

export const STOP_NOTHING_YET = "There's nothing to stop yet. Try again once the agent is working.";

export interface RefusedCall {
  readonly failure: AgentCallFailure;
  readonly unreached?: RepositoryUnreached | undefined;
  readonly resetsAt?: number | undefined;
  readonly capped?: true | undefined;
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
  readonly vmsUnavailable?: DeviceVmsUnavailable | undefined;
}

const UNNAMED_DEVICE = "Your device";

const RUN_IN_CLOUD = "or start it in the cloud";

const DEVICE_WAKE = {
  [DEVICE_PLATFORM.DARWIN]: "Wake it and log in on it",
  [DEVICE_PLATFORM.LINUX]: "Check that it's on, connected, and running vespin-host",
} as const satisfies Record<DevicePlatform, string>;

function localAgentRefusalWords(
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
      return `${name} can't run Grok Build agents. Update its host if it's a Mac, choose another model, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.NO_HARNESS:
      return `${name} can't run this model's agents. Choose a model it runs, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.PREPARING:
      return `${name} is still getting ready for local agents. Try again in a few minutes.`;
    case LOCAL_AGENT_REFUSAL.SETUP_FAILED:
      return `${name} couldn't set up local agents. Try again in a few minutes, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.NOT_OWNER:
      return `${device?.name ?? "This device"} can't take this agent. ${device?.owner ?? "Its owner"} can't see this task.`;
    case LOCAL_AGENT_REFUSAL.GITHUB_SIGN_IN:
      return `${name} runs an older vespin-host, which can't work in a repository on its own GitHub sign-in. Update its host, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.PERMISSION_MODES:
      return `${name} runs an older version of ${PRODUCT_NAME}, which would run this agent without asking. Update ${PRODUCT_NAME} on this machine to use Ask for approval, or switch this agent to Full access.`;
    case LOCAL_AGENT_REFUSAL.PAUSED:
      return `${name} is paused, so it isn't picked to run agents. Turn on Run agents here when picked in Settings › Your machines, ${RUN_IN_CLOUD}.`;
    case LOCAL_AGENT_REFUSAL.VMS_UNAVAILABLE:
      return device?.vmsUnavailable === undefined
        ? `VMs unavailable on ${name}. Start it in the cloud or on another machine.`
        : `VMs unavailable on ${name}: ${DEVICE_VMS_UNAVAILABLE_WHY[device.vmsUnavailable]}. Start it in the cloud or on another machine.`;
    case LOCAL_AGENT_REFUSAL.VMS_UNREPORTED:
      return `${name} hasn't reported whether it can run VMs yet. Try again in a moment; if it keeps saying so, update its host, ${RUN_IN_CLOUD}.`;
    case undefined:
      return `${name} couldn't take this agent. Try again, ${RUN_IN_CLOUD}.`;
  }
}

function deviceAwayWords(device: RefusingDevice | undefined): string {
  return `${device?.name ?? UNNAMED_DEVICE} is offline. Unpushed changes stay on it.`;
}

const ACTION = {
  START: "start an agent",
  MESSAGE: "message this agent",
  CALL: "call this agent",
} as const;

function credentialMissingWords(
  provider: ModelProvider | undefined,
  action: (typeof ACTION)[keyof typeof ACTION],
): string {
  const harness =
    provider === undefined ? orList(MODEL_PROVIDERS.map(harnessNameOf)) : harnessNameOf(provider);

  return `Connect ${harness} in Settings to ${action}.`;
}

function keyUnreadableWords(action: (typeof ACTION)[keyof typeof ACTION]): string {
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

function billingRequiredWords(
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
    case AGENT_CALL_FAILURE.ID_TAKEN:
    case AGENT_CALL_FAILURE.SANDBOX_UNSUPPORTED:
      return "The agent could not be started.";
    case AGENT_CALL_FAILURE.PHOTO_REFUSED:
    case AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT:
      return UPLOAD_NOT_KEPT;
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
    case AGENT_CALL_FAILURE.ID_TAKEN:
    case AGENT_CALL_FAILURE.PHOTO_REFUSED:
    case AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT:
    case AGENT_CALL_FAILURE.SANDBOX_UNSUPPORTED:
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
    case AGENT_CALL_FAILURE.SANDBOX_UNSUPPORTED:
    case AGENT_CALL_FAILURE.PERMISSION_MODE_REFUSED:
      return `${MESSAGE_NOT_SENT} Try again.`;
    case AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED:
      return localAgentRefusalWords(LOCAL_AGENT_REFUSAL.MAC_AWAY, undefined);
    case AGENT_CALL_FAILURE.UNANSWERED:
      return ACT_UNREACHED_WORDS;
    case AGENT_CALL_FAILURE.AGENT_RETIRED:
      return MESSAGE_RETIRED;
    case AGENT_CALL_FAILURE.DEVICE_REMOVED:
      return HOST_REMOVED;
    case AGENT_CALL_FAILURE.CHECKOUT_SNAPSHOT_MISSING:
      return FILES_NOT_RESTORED;
    case AGENT_CALL_FAILURE.ID_TAKEN:
      return MESSAGE_NOT_SENT;
    case AGENT_CALL_FAILURE.PHOTO_REFUSED:
    case AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT:
      return UPLOAD_NOT_KEPT;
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

const BOX_RETIRED = "This agent has ended.";

export const PLAN_PAYER_WORDS = {
  [AGENT_PAYER.CLAUDE_SUBSCRIPTION]: "Claude plan",
  [AGENT_PAYER.CHATGPT_SUBSCRIPTION]: "Codex plan",
  [AGENT_PAYER.GEMINI_SUBSCRIPTION]: "Google AI plan",
} as const satisfies Partial<Record<AgentPayer, string>>;

const START_PLAN_INELIGIBLE = {
  INLINE: "Your plan isn't eligible to run this agent. Choose your API key.",
  ALONE:
    "Your plan isn't eligible to run this agent. Choose your API key in Settings to start one.",
} as const;

function planPayer(payer: AgentPayer | undefined): payer is keyof typeof PLAN_PAYER_WORDS {
  return payer !== undefined && payer in PLAN_PAYER_WORDS;
}

function planSignedOutWords(payer: AgentPayer | undefined, purpose = ""): string {
  const plan = planPayer(payer) ? PLAN_PAYER_WORDS[payer] : "plan";

  return `Your ${plan} is signed out. Connect it again in Settings${purpose}.`;
}

function startPlanRefusal(failure: AgentCallFailure): string {
  return failure === AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT
    ? planSignedOutWords(undefined)
    : START_PLAN_INELIGIBLE.INLINE;
}

function startPlanRefusalAlone(failure: AgentCallFailure): string {
  return failure === AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT
    ? planSignedOutWords(undefined, " to start an agent")
    : START_PLAN_INELIGIBLE.ALONE;
}

const KEY_UNREADABLE_NOTE = "Your saved API key can't be read. Save it again.";

function settingsFailure(
  refused: RefusedCall,
  action: (typeof ACTION)[keyof typeof ACTION],
): Failure | undefined {
  switch (refused.failure) {
    case AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING:
      return credentialMissingFailure(refused, action);
    case AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE:
      return { reason: FAILURE_REASON.CONNECT_AGENTS, text: KEY_UNREADABLE_NOTE };
    case AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT:
    case AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE:
      return action === ACTION.START
        ? { reason: FAILURE_REASON.CONNECT_AGENTS, text: startPlanRefusal(refused.failure) }
        : undefined;
    default:
      return undefined;
  }
}

function credentialMissingFailure(
  refused: RefusedCall,
  action: (typeof ACTION)[keyof typeof ACTION],
): Failure {
  return {
    reason: FAILURE_REASON.CONNECT_AGENTS,
    text: credentialMissingWords(refused.provider, action),
    provider: refused.provider,
  };
}

function limitResetsWords(resetsAt: number): string {
  return `${LIMIT_REACHED_WORDS} · Resets ${dayAndTimeText(resetsAt)}`;
}

function capsResumeWords(resetsAt: number): string {
  return `${PLAN_CAPS_WORDS.REACHED} · ${PLAN_CAPS_WORDS.RESUMES_AT} ${dayAndTimeText(resetsAt)}`;
}

function planRefusalWords(refused: RefusedCall, payer: AgentPayer | undefined): string | undefined {
  if (refused.failure === AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED) {
    if (refused.resetsAt === undefined)
      return refused.capped === true ? PLAN_CAPS_WORDS.REACHED : undefined;

    return refused.capped === true
      ? capsResumeWords(refused.resetsAt)
      : limitResetsWords(refused.resetsAt);
  }

  if (refused.failure === AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT && planPayer(payer)) {
    return planSignedOutWords(payer);
  }

  return undefined;
}

function billingFailure(refused: RefusedCall, taskId: string | null): Failure {
  const text = billingRequiredWords(refused.billingRefusal, refused.billingManager);

  if (refused.billingManager !== true || taskId === null) return callFailure(text);

  return {
    reason:
      refused.billingRefusal === BILLING_REFUSAL.BLOCKED
        ? FAILURE_REASON.MANAGE_BILLING
        : FAILURE_REASON.SET_UP_BILLING,
    text,
    taskId,
  };
}

export function startRefusalNote(
  refused: RefusedCall,
  taskId: string | null,
  device?: RefusingDevice,
): Failure {
  if (refused.failure === AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE) {
    return unreachedFailure(refused.unreached, taskId);
  }

  if (refused.failure === AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED) {
    return callFailure(
      localAgentRefusalWords(refused.localAgentRefusal, refused.refusedDevice ?? device),
    );
  }

  if (refused.failure === AGENT_CALL_FAILURE.BILLING_REQUIRED) {
    return billingFailure(refused, taskId);
  }

  return (
    settingsFailure(refused, ACTION.START) ??
    callFailure(planRefusalWords(refused, undefined) ?? startFailureWords(refused.failure))
  );
}

function wordsAlone(
  refused: RefusedCall,
  note: Failure,
  action: (typeof ACTION)[keyof typeof ACTION],
): string {
  if (note.reason !== FAILURE_REASON.CONNECT_AGENTS) return note.text;

  switch (refused.failure) {
    case AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE:
      return keyUnreadableWords(action);
    case AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT:
    case AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE:
      return action === ACTION.START ? startPlanRefusalAlone(refused.failure) : note.text;
    default:
      return note.text;
  }
}

export function continueRefusalNote(refused: RefusedCall, taskId: string | null): Failure {
  const note = startRefusalNote(refused, taskId);

  return { ...note, text: wordsAlone(refused, note, ACTION.START) };
}

export function startRefusalWords(refused: RefusedCall, taskId: string | null): string {
  return continueRefusalNote(refused, taskId).text;
}

function callFailure(text: string): Failure {
  return { reason: FAILURE_REASON.OTHER, text };
}

function unreachedFailure(
  unreached: RepositoryUnreached | undefined,
  taskId: string | null,
): Failure {
  if (unreached?.reason === REPOSITORY_UNREACHED.NOT_SELECTED) {
    return {
      reason: FAILURE_REASON.ADD_REPOSITORY,
      text: `${PRODUCT_NAME}'s GitHub App doesn't have access to ${unreached.repository}.`,
      repository: unreached.repository,
      settingsUrl: unreached.settingsUrl,
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_INVALID) {
    return { reason: FAILURE_REASON.GITHUB_TOKEN, text: "Your GitHub token was refused." };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_SSO) {
    const [organization = unreached.repository] = unreached.repository.split("/");

    return {
      reason: FAILURE_REASON.AUTHORIZE_TOKEN,
      text: `Your GitHub token isn't authorized for ${organization}'s SAML SSO.`,
      organization,
      authorizeUrl: unreached.authorizeUrl,
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.NO_TOKEN) {
    return {
      reason: FAILURE_REASON.GITHUB_TOKEN,
      text: "Your saved GitHub token could not be opened.",
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_NO_ACCESS) {
    return {
      reason: FAILURE_REASON.GITHUB_TOKEN,
      text: `Your GitHub token cannot access ${unreached.repository}. Check the repository still exists under that name, or ask its owner to give your GitHub account access.`,
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_CANNOT_PUSH) {
    return {
      reason: FAILURE_REASON.GITHUB_TOKEN,
      text: `Your GitHub token cannot push to ${unreached.repository}. Ask its owner to give your GitHub account write access.`,
    };
  }

  if (unreached === undefined || taskId === null) {
    return callFailure(SHARED_FAILURE_NOTE[AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]);
  }

  const { repository } = unreached;

  switch (unreached.reason) {
    case REPOSITORY_UNREACHED.NOT_CONNECTED:
      return {
        reason: FAILURE_REASON.CONNECT_GITHUB,
        text: `This workspace isn't connected to GitHub, so ${PRODUCT_NAME} cannot reach ${repository}.`,
        taskId: taskId,
      };
    case REPOSITORY_UNREACHED.CONNECTION_LAPSED:
      return {
        reason: FAILURE_REASON.RECONNECT_GITHUB,
        text: `This workspace's GitHub connection was removed or suspended, so ${PRODUCT_NAME} cannot reach ${repository}.`,
        taskId: taskId,
      };
    case REPOSITORY_UNREACHED.OTHER_OWNER:
      return {
        reason: FAILURE_REASON.OTHER,
        text:
          unreached.connectedTo === undefined
            ? `${repository} isn't under the GitHub account this workspace is connected to.`
            : `${repository} isn't under ${unreached.connectedTo}, the GitHub account this workspace is connected to.`,
      };
    case REPOSITORY_UNREACHED.GONE:
      return {
        reason: FAILURE_REASON.OTHER,
        text: `${repository} was renamed, transferred, or deleted on GitHub.`,
      };
    case REPOSITORY_UNREACHED.UNCHECKED:
      return {
        reason: FAILURE_REASON.OTHER,
        text: `${repository} is unchecked in this workspace's GitHub repositories, so ${PRODUCT_NAME} cannot reach it.`,
      };
    case REPOSITORY_UNREACHED.OTHER_WORKSPACE:
      return {
        reason: FAILURE_REASON.MOVE_TASK,
        text: `${repository} is connected to ${unreached.workspace.name}, not this workspace.`,
        taskId: taskId,
        workspace: unreached.workspace,
      };
  }
}

function starterKeyWords(failure: AgentCallFailure, starter: string): string | undefined {
  if (failure === AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE) {
    return `${starter}'s saved API key can't be read. They save it again in Settings to unblock this agent.`;
  }

  if (failure === AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING) {
    return `${starter} has no plan or API key connected for this agent. They connect one in Settings to unblock it.`;
  }

  return undefined;
}

export function callRefusalWords(
  refused: RefusedCall,
  starter: string | undefined,
): string | undefined {
  switch (refused.failure) {
    case AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING:
      return (
        (starter === undefined ? undefined : starterKeyWords(refused.failure, starter)) ??
        credentialMissingWords(refused.provider, ACTION.CALL)
      );
    case AGENT_CALL_FAILURE.NOT_FOUND:
    case AGENT_CALL_FAILURE.NOT_PERMITTED:
    case AGENT_CALL_FAILURE.AGENT_RETIRED:
      return messageFailureWords(refused.failure);
    default:
      return undefined;
  }
}

export function messageRefusalNote(
  refused: RefusedCall,
  taskId: string | null,
  payer?: AgentPayer | undefined,
  starter?: string | undefined,
): Failure {
  if (refused.failure === AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE) {
    return unreachedFailure(refused.unreached, taskId);
  }

  if (refused.failure === AGENT_CALL_FAILURE.AGENT_RETIRED) return callFailure(BOX_RETIRED);

  if (refused.failure === AGENT_CALL_FAILURE.DEVICE_REMOVED) return callFailure(HOST_REMOVED);

  if (refused.failure === AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED) {
    const refusal = refused.localAgentRefusal ?? LOCAL_AGENT_REFUSAL.MAC_AWAY;

    return callFailure(
      refusal === LOCAL_AGENT_REFUSAL.MAC_AWAY
        ? deviceAwayWords(refused.refusedDevice)
        : localAgentRefusalWords(refusal, refused.refusedDevice),
    );
  }

  const theirs = starter === undefined ? undefined : starterKeyWords(refused.failure, starter);

  if (theirs !== undefined) return callFailure(theirs);

  return (
    settingsFailure(refused, ACTION.MESSAGE) ??
    callFailure(planRefusalWords(refused, payer) ?? messageNoteWords(refused.failure))
  );
}

export interface RefusedAgent {
  readonly taskId: string | null;
  readonly runtime?: AgentRuntime | undefined;
  readonly startedBy?: DescriptionEditor | undefined;
}

export function keptRefusedAgent(
  held: RefusedAgent | undefined,
  built: RefusedAgent | undefined,
): RefusedAgent | undefined {
  return held !== undefined &&
    built !== undefined &&
    held.taskId === built.taskId &&
    held.runtime === built.runtime &&
    Equal.equals(held.startedBy, built.startedBy)
    ? held
    : built;
}

export function messageRefusalWords(
  refused: RefusedCall,
  agent: RefusedAgent | undefined,
  readerId: string | undefined,
): string {
  const payer = planPayerOf(agent?.runtime);
  const starter = teammateStarter(agent?.startedBy, readerId);
  const named = { ...refused, provider: refused.provider ?? providerOfRuntime(agent?.runtime) };

  const note = messageRefusalNote(named, agent?.taskId ?? null, payer, starter);

  return wordsAlone(named, note, ACTION.MESSAGE);
}

function messageNoteWords(failure: AgentCallFailure): string {
  switch (failure) {
    case AGENT_CALL_FAILURE.NO_REPOSITORY:
    case AGENT_CALL_FAILURE.INVALID_CHOICE:
    case AGENT_CALL_FAILURE.OPENAI_KEY_MISSING:
      return MESSAGE_NOT_SENT;
    case AGENT_CALL_FAILURE.GITHUB_UNANSWERED:
      return SHARED_FAILURE_NOTE[failure];
    case AGENT_CALL_FAILURE.UNANSWERED:
      return NOT_HEARD_BACK;
    default:
      return messageFailureWords(failure);
  }
}
