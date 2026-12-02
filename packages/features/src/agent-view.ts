import { CommandPrefixSchema, literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { accountInboxAnswerSchema } from "./account-inbox-wire.js";
import {
  agentPermissionModeRequestSchema,
  approvalAnswerRequestSchema,
} from "./agent-approval-wire.js";
import type { QueuedMessage } from "./agent-queue-wire.js";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  agentAnswerSchema,
  agentArchiveRequestSchema,
  agentBeforeSchema,
  agentCallIdSchema,
  agentChatHoldSchema,
  agentChatSendRequestSchema,
  agentFaceRequestSchema,
  agentInstructionsRequestSchema,
  agentMessageRequestSchema,
  agentMessagesAnswerSchema,
  agentPinRequestSchema,
  agentQueueChangeSchema,
  agentRenameRequestSchema,
  agentServersRequestSchema,
  agentStartRequestFields,
  agentSummarySchema,
  localAgentRefusalSchema,
  type MessageComment,
  refusedDeviceSchema,
} from "./agent-wire.js";
import { AUDIO_TYPE } from "./audio-signature.js";
import { billingRequiredDataSchema } from "./billing-refusal-wire.js";
import { accountContract } from "./contract/account.js";
import { agentPullRequestsContract } from "./contract/agent-pull-requests.js";
import { agentsContract } from "./contract/agents.js";
import { dictationContract } from "./contract/dictation.js";
import { githubTokenContract } from "./contract/github-token.js";
import { hostsContract } from "./contract/hosts.js";
import { inboxContract } from "./contract/inbox.js";
import { liveActivitiesContract } from "./contract/live-activities.js";
import { messagesContract } from "./contract/messages.js";
import { modelsContract } from "./contract/models.js";
import { pushDevicesContract } from "./contract/push-devices.js";
import { voiceContract } from "./contract/voice.js";
import { CONVERSATION_MEDIA_TYPE } from "./conversation-picture-wire.js";
import { dictationRequestSchema } from "./dictation-wire.js";
import { failureFactsSchema } from "./failure-facts.js";
import { GITHUB_IMAGE_BOUNDS, GITHUB_IMAGE_TYPE } from "./github-image.js";
import { githubTokenSaveRequestSchema } from "./github-token-wire.js";
import { hostIdRequestSchema, machineChangeRequestSchema } from "./host-wire.js";
import { answerView, failureSetOf, HOSTED_CALL_FAILURE } from "./hosted-failure.js";
import {
  inboxAcknowledgeRequestSchema,
  inboxAnswerSchema,
  inboxCloseRequestSchema,
  inboxMessageRequestSchema,
  inboxReadAllRequestSchema,
  inboxStartRequestSchema,
  inboxTakeBackRequestSchema,
} from "./inbox-wire.js";
import {
  liveActivityEndedRequestSchema,
  liveActivityTokenRequestSchema,
} from "./live-activity-wire.js";
import { machineAskAnswerRequestSchema } from "./machine-ask-wire.js";
import {
  managerChatEditRequestSchema,
  managerChatReactRequestSchema,
} from "./manager-chat-live.js";
import {
  MEMORY_QUERY,
  memoryIdSchema,
  memoryManagerIdSchema,
  memorySaveRequestSchema,
} from "./memory-wire.js";
import { modelChoiceSchema, modelProviderSchema } from "./models-wire.js";
import {
  chatGptDeviceLoginRequestSchema,
  chatGptDeviceStartRequestSchema,
  GEMINI_PLAN_LOGIN,
  geminiPlanLoginCodeRequestSchema,
  geminiPlanLoginRequestSchema,
  geminiPlanLoginStartRequestSchema,
  modelApiProviderSchema,
  PROVIDER_KEY_PROVIDER,
  planUsageRefreshRequestSchema,
  providerKeyForAgentsRequestSchema,
  providerKeyKindSchema,
  providerKeyResetCreditRequestSchema,
  providerKeySaveRequestSchema,
  subscriptionIdSchema,
  subscriptionLabelRequestSchema,
  subscriptionOrderRequestSchema,
} from "./provider-key-wire.js";
import {
  pushDeviceNotifyRequestSchema,
  pushDeviceRegisterRequestSchema,
  pushDeviceUnregisterRequestSchema,
} from "./push-device-wire.js";
import { readMarkSchema } from "./read-mark.js";
import { replyButtonSentSchema } from "./reply-button-wire.js";
import { repositoryUnreachedSchema } from "./repository-reach-wire.js";
import { countedNumber, HOSTED_API_ERROR, wireUuidSchema } from "./service-wire.js";
import {
  soundAddRequestSchema,
  soundChoiceRequestSchema,
  soundIdSchema,
  soundRenameRequestSchema,
} from "./sound-clip-wire.js";
import { MP4_TYPE, playableVideoTypeSchema } from "./video-signature.js";
import { viewChoiceWriteSchema } from "./view-choice-wire.js";
import { voiceSessionRequestSchema } from "./voice-wire.js";

/**
 * agent-view.ts -- a task's coding agents as one Mac's window hears them: each call's answer whole, or why there is none.
 *
 * The host asks the service for these on the window's behalf and answers
 * the window one of the shapes here, so a window draws an answer or draws
 * why, and nothing the service said beyond that reaches it. The failures
 * are the few a window can act on: the service never answered, the task or
 * the agent is gone, the task names no repository yet, the App does not
 * reach it, the choice named is
 * not one the service offers now, or — for a message, and for an answer to
 * the task's inbox, which may reach the agent as one — the words run past
 * the bound, the agent's session is still coming up, or it has ended for
 * good.
 *
 * The account's own provider keys travel here too, since they are what an
 * agent runs on: the keys as hints and statuses, a save, and a removal. A
 * save's params carry the key once, into the host and on to the service;
 * no answer here carries one.
 *
 * A clip dictated into an agent's message box travels here too, since the
 * box is an agent's: the clip and its words to listen for, and the text
 * back, or why there is none, the account having saved no OpenAI key among
 * the reasons. A voice call into an agent travels here for the same reason:
 * the panel's SDP offer and GPT-Live's answer back, and the call's seconds
 * once it ends.
 */

/**
 * The failures the window reads in an older spelling than the refusal's
 * own: a choice the service refuses as an invalid request is one it does
 * not offer now.
 */
export const AGENT_RENAMES = {
  [HOSTED_API_ERROR.INVALID_REQUEST]: "invalid-choice",
} as const;

/** The procedures of the account's own the agent client asks through `hostedCall`, as their contracts declare their refusals. */
const AGENT_ACCOUNT_CALLS = {
  models: modelsContract,
  dictation: dictationContract,
  voice: voiceContract,
  pushDevices: pushDevicesContract,
  liveActivities: liveActivitiesContract,
  githubToken: githubTokenContract,
  account: {
    writePreferences: accountContract.writePreferences,
    providerKeys: accountContract.providerKeys,
    saveProviderKey: accountContract.saveProviderKey,
    setProviderKeyForAgents: accountContract.setProviderKeyForAgents,
    useResetCredit: accountContract.useResetCredit,
    refreshPlanUsage: accountContract.refreshPlanUsage,
    renameSubscription: accountContract.renameSubscription,
    reorderSubscriptions: accountContract.reorderSubscriptions,
    removeProviderKey: accountContract.removeProviderKey,
    memories: accountContract.memories,
    forgetMemory: accountContract.forgetMemory,
    startChatGptDeviceLogin: accountContract.startChatGptDeviceLogin,
    pollChatGptDeviceLogin: accountContract.pollChatGptDeviceLogin,
    cancelChatGptDeviceLogin: accountContract.cancelChatGptDeviceLogin,
    startGeminiPlanLogin: accountContract.startGeminiPlanLogin,
    pollGeminiPlanLogin: accountContract.pollGeminiPlanLogin,
    sendGeminiPlanLoginCode: accountContract.sendGeminiPlanLoginCode,
    cancelGeminiPlanLogin: accountContract.cancelGeminiPlanLogin,
    sound: accountContract.sound,
    addSound: accountContract.addSound,
    renameSound: accountContract.renameSound,
    removeSound: accountContract.removeSound,
    chooseSound: accountContract.chooseSound,
    writeViewChoice: accountContract.writeViewChoice,
  },
};

/** The account's hosts the agent client lists, reads the presence of, and removes through `hostedCall`, as their contracts declare their refusals. */
const AGENT_HOST_CALLS = {
  hosts: {
    list: hostsContract.list,
    presence: hostsContract.presence,
    remove: hostsContract.remove,
  },
};

/** The refusals a call reads as no answer though its procedure declares them, as the table it read its refusals through before read every one it did not name. */
const READ_AS_UNANSWERED = HOSTED_CALL_FAILURE.UNANSWERED;

/** How a delete reads its refusals: the agent gone, or one still starting with no turn to stop yet; a Stop's other refusals are no answer. */
export const AGENT_DELETE_RENAMES = {
  [HOSTED_API_ERROR.NOT_PERMITTED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_RETIRED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.DEVICE_REMOVED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: READ_AS_UNANSWERED,
} as const;

/** How an archive reads its refusals: as a delete does, every other refusal of a change no answer. */
export const AGENT_ARCHIVE_RENAMES = {
  ...AGENT_DELETE_RENAMES,
  [HOSTED_API_ERROR.ALREADY_WRITTEN]: READ_AS_UNANSWERED,
} as const;

/** How a model and effort chosen reads its refusals: the agent gone, or a choice the catalog does not offer; every other refusal of a change no answer. */
export const AGENT_CHOOSE_RENAMES = {
  ...AGENT_ARCHIVE_RENAMES,
  ...AGENT_RENAMES,
  [HOSTED_API_ERROR.AGENT_NOT_READY]: READ_AS_UNANSWERED,
} as const;

/** How a Start reads its refusals: each as its own failure, a choice the catalog does not offer as one the service does not offer now, and a branch gone or an agent gone from its routing as no answer. */
export const AGENT_START_RENAMES = {
  ...AGENT_RENAMES,
  [HOSTED_API_ERROR.BRANCH_NOT_FOUND]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_RETIRED]: READ_AS_UNANSWERED,
} as const;

/**
 * How the agent rows and the Starts read their refusals as one set: a
 * choice refused as an invalid request is one the service does not offer
 * now, and a key already written under, a branch gone, and an agent gone
 * from its routing are no answer to every one of them.
 */
const AGENT_ROW_RENAMES = {
  ...AGENT_RENAMES,
  [HOSTED_API_ERROR.ALREADY_WRITTEN]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.BRANCH_NOT_FOUND]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_RETIRED]: READ_AS_UNANSWERED,
} as const;

/** A task's and a workspace's agents listed, an agent started, changed, and deleted, as the agent client asks them through `hostedCall`, as their contracts declare their refusals. */
const AGENT_ROW_CALLS = {
  agents: {
    listOfTask: agentsContract.listOfTask,
    listOfWorkspace: agentsContract.listOfWorkspace,
    start: agentsContract.start,
    startFrom: agentsContract.startFrom,
    change: agentsContract.change,
    delete: agentsContract.delete,
    setDefaultMachine: agentsContract.setDefaultMachine,
  },
};

/**
 * How a call that reads only its agent gone as its own failure reads its
 * refusals: every other refusal its procedure declares no answer, as the
 * table it read its refusals through before read every one it did not
 * name. A key already written under is left as it is, since the host reads
 * a keyed write taken already by it (`keyed-write.ts`).
 */
export const AGENT_NOT_FOUND_RENAMES = {
  [HOSTED_API_ERROR.NOT_PERMITTED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_NOT_READY]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_RETIRED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.DEVICE_REMOVED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.GITHUB_UNANSWERED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.BRANCH_NOT_FOUND]: READ_AS_UNANSWERED,
} as const;

/**
 * How the window reads a change to a pull request and its files viewed: as
 * a call that reads only its agent gone does, but that a repository out of
 * reach is a failure it offers access for (`pull-request-writes.tsx`),
 * though the client reads it as no answer, as it always has.
 */
const {
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE]: _reachOffered,
  ...PULL_REQUEST_WRITE_VIEW_RENAMES
} = AGENT_NOT_FOUND_RENAMES;

/** One agent read as its page, stopped, taken back, its changes, tools, and review options read, and its pull request read and changed, as the agent client asks them through `hostedCall`, as their contracts declare their refusals. */
const AGENT_PAGE_CALLS = {
  agents: {
    read: agentsContract.read,
    stop: agentsContract.stop,
    rewind: agentsContract.rewind,
    changes: agentsContract.changes,
    reviewOptions: agentsContract.reviewOptions,
    workspaceTools: agentsContract.workspaceTools,
  },
  agentPullRequests: agentPullRequestsContract,
};

/** How a member's answer, close, or read state written reads a key already written under: no answer, as the table each read its refusals through before read every refusal it did not name. */
export const AGENT_INBOX_WRITE_RENAMES = {
  [HOSTED_API_ERROR.ALREADY_WRITTEN]: READ_AS_UNANSWERED,
} as const;

/** An agent's transcript and its workers' read, a message and a change of the queue, and the member's writes on the inbox and an item's home read, as the agent client asks them through `hostedCall`, as their contracts declare their refusals. */
const AGENT_MESSAGE_CALLS = {
  messages: {
    agent: messagesContract.agent,
    agentWorker: messagesContract.agentWorker,
    send: messagesContract.send,
    queue: messagesContract.queue,
    agentNewest: messagesContract.agentNewest,
    agentWorkerNewest: messagesContract.agentWorkerNewest,
    agentPart: messagesContract.agentPart,
    agentWorkerPart: messagesContract.agentWorkerPart,
  },
  inbox: {
    answer: inboxContract.answer,
    close: inboxContract.close,
    takeBack: inboxContract.takeBack,
    message: inboxContract.message,
    start: inboxContract.start,
    home: inboxContract.home,
    markItemRead: inboxContract.markItemRead,
    markItemUnread: inboxContract.markItemUnread,
    remindItem: inboxContract.remindItem,
    markAllRead: inboxContract.markAllRead,
  },
  agents: {
    remindThread: agentsContract.remindThread,
  },
};

/**
 * Why a coding-agent call answered nothing a window can draw: the failures
 * the account's own procedures, its hosts', the agent rows' and Starts', and
 * the messages' and the inbox's, and an agent's page's and its pull
 * request's declare (`AGENT_ACCOUNT_CALLS`, `AGENT_HOST_CALLS`,
 * `AGENT_ROW_CALLS`, `AGENT_MESSAGE_CALLS`, `AGENT_PAGE_CALLS`), among them
 * no answer at all (`unanswered`), the task, agent, workspace, or host not one
 * the account holds (`not-found`), one only another member may act on
 * (`not-permitted`), a model or effort the service does not offer now
 * (`invalid-choice`), a clip dictated with no OpenAI key saved
 * (`openai-key-missing`), and a ChatGPT sign-in braked (`quota-exhausted`)
 * or given no code (`upstream-error`), a task that names no repository for
 * a Start to check out (`no-repository`), repositories a Start or an agent
 * named beside its own refused (`extra-repository-refused`), a repository
 * out of reach (`repository-not-reachable`) or not read off GitHub
 * (`github-unanswered`), words past a message's bound (`message-too-long`),
 * a session still coming up (`agent-not-ready`), ended for good
 * (`agent-retired`), on a device removed (`device-removed`) or one that
 * would not take it (`local-agent-refused`), or on a harness not reached
 * from here (`native-agent-not-here`), and a plan or a key that cannot pay
 * (`agent-plan-*`, `agent-credential-missing`, `agent-api-key-unreadable`),
 * each with the facts that travel beside it where the service said.
 */
export const AGENT_CALL_FAILURE = {
  ...failureSetOf(AGENT_ACCOUNT_CALLS, { as: AGENT_RENAMES }),
  ...failureSetOf(AGENT_HOST_CALLS),
  ...failureSetOf(AGENT_ROW_CALLS, { as: AGENT_ROW_RENAMES }),
  ...failureSetOf(AGENT_MESSAGE_CALLS, { as: AGENT_INBOX_WRITE_RENAMES }),
  ...failureSetOf(AGENT_PAGE_CALLS, { as: AGENT_NOT_FOUND_RENAMES }),
} as const;

export type AgentCallFailure = (typeof AGENT_CALL_FAILURE)[keyof typeof AGENT_CALL_FAILURE];

const failureSchema = EffectSchema.Literals(Object.values(AGENT_CALL_FAILURE));

/** Whether a failure is one an agent call names, which its words say (`agent-refusal-words.ts`). */
export const isAgentCallFailure = EffectSchema.is(failureSchema);

/** A failed call, as every answer below spells one, with the facts of what failed beneath it where the host caught it (`failure-facts.ts`), which the window reports and never draws. */
const failed = EffectSchema.Struct({
  failure: failureSchema,
  cause: EffectSchema.optionalKey(failureFactsSchema),
});

/** A failed start or message, with why the repository is out of reach where it is and the service said (`repository-reach-wire.ts`), when a plan's reached limit resets where it is that, the provider whose credential is missing where it is that, why the task's device would not take the agent, with the device and its owner where it is another member's, where it is that, and why billing refused a cloud agent, and whether the reader manages billing, where it is that. */
const failedReaching = EffectSchema.Struct({
  ...failed.fields,
  unreached: EffectSchema.optionalKey(repositoryUnreachedSchema),
  resetsAt: EffectSchema.optionalKey(EffectSchema.Number),
  provider: EffectSchema.optionalKey(modelProviderSchema),
  localAgentRefusal: EffectSchema.optionalKey(localAgentRefusalSchema),
  refusedDevice: EffectSchema.optionalKey(refusedDeviceSchema),
  ...billingRequiredDataSchema.fields,
});

/**
 * A member's words on an inbox thread as the window hears them: the
 * answer, or the failure alone, without the facts a message to an agent
 * carries beside its refusal (why a repository is out of reach, when a
 * plan's limit resets, whose credential is missing, why a device would not
 * take it), which the window has never heard for these calls.
 */
function factsUnheard<
  Output extends EffectSchema.Top,
  Failure extends EffectSchema.Top,
  Cause extends EffectSchema.Top,
>(
  view: EffectSchema.Union<
    readonly [Output, EffectSchema.Struct<{ readonly failure: Failure; readonly cause: Cause }>]
  >,
) {
  const [output, failed] = view.members;

  return EffectSchema.Union([
    output,
    EffectSchema.Struct({ failure: failed.fields.failure, cause: failed.fields.cause }),
  ]);
}

/** The models the service offers, as the window hears them: the list and the Mac a Start may run on where it offers one (`modelsAnswerSchema`), or why there is none. */
const agentModelsAnswerSchema = answerView(modelsContract.list);

export type AgentModelsAnswer = typeof agentModelsAnswerSchema.Type;

/** The account's default model and effort, as the window hears them written: the choice as kept, with the transaction it committed in where the service names one, or why there is none. */
export const agentDefaultAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    choice: modelChoiceSchema,
    txid: EffectSchema.optionalKey(EffectSchema.String),
  }),
  answerView(accountContract.writePreferences, { as: AGENT_RENAMES }).members[1],
]);

export type AgentDefaultAnswer = typeof agentDefaultAnswerViewSchema.Type;

/** Whose API key chapters run on, as the window hears it written: the provider as kept, with the transaction it committed in, or why it is unchanged. */
export const chaptersProviderAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    provider: modelProviderSchema,
    txid: EffectSchema.optionalKey(EffectSchema.String),
  }),
  failed,
]);

export type ChaptersProviderAnswer = typeof chaptersProviderAnswerViewSchema.Type;

/** The account's hosts, as the window hears them read (`host-wire.ts`): the list and the install script's address, or why there is none. */
const hostsAnswerViewSchema = answerView(hostsContract.list);

export type HostsAnswerView = typeof hostsAnswerViewSchema.Type;

/** How long ago the reader's devices last beat, as the window hears it read, or why not. */
const devicePresenceAnswerViewSchema = answerView(hostsContract.presence);

export type DevicePresenceAnswerView = typeof devicePresenceAnswerViewSchema.Type;

/** The apps the reader's own machines always allow, as the window hears them read, or why not. */
export const machineAllowedAppsAnswerViewSchema = answerView(hostsContract.allowedApps);

export type MachineAllowedAppsAnswerView = typeof machineAllowedAppsAnswerViewSchema.Type;

/** One app's icon as one of the account's own Macs drew it, as the window hears it: the icon, none, or why not. */
export const macAppIconAnswerViewSchema = answerView(hostsContract.appIcon);

export type MacAppIconAnswerView = typeof macAppIconAnswerViewSchema.Type;

/** A host removed, as the window hears it: done, or why not. */
export const hostDoneAnswerViewSchema = answerView(hostsContract.remove);

export type HostDoneAnswerView = typeof hostDoneAnswerViewSchema.Type;

/** What removing a host names: its id. */
export const hostIdParamsSchema = hostIdRequestSchema;

/** An ask one of the account's machines holds, answered from this device: the answer that stands, or why not. */
export const machineAskAnsweredViewSchema = answerView(hostsContract.answerMachineAsk);

export type MachineAskAnsweredView = typeof machineAskAnsweredViewSchema.Type;

/** What answering an ask names: its id, the decision, and a denial's words. */
export const machineAskAnswerParamsSchema = machineAskAnswerRequestSchema;

/** What changing one of the account's machines names: its id, and each setting changed, or an app taken back from those it always allows. */
export const machineChangeParamsSchema = machineChangeRequestSchema;

export type MachineChangeParams = typeof machineChangeParamsSchema.Type;

/**
 * What turning Run agents on this Mac on or off answers: done, with what of
 * a turn off did not land, or why it could not be. Turned off, the host's
 * state is gone either way; the service may not have taken its leave, so
 * the account may still list it (`stillListed`), and an agent's folder may
 * still stand, the words it could not be removed with (`folderLeft`).
 * Refused where this Mac's host is another account's (`anotherAccount`),
 * which the account signed in does not hold, so cannot turn on or off.
 */
export const thisMacHostSetAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    done: EffectSchema.Literal(true),
    stillListed: EffectSchema.optionalKey(EffectSchema.Literal(true)),
    folderLeft: EffectSchema.optionalKey(EffectSchema.String),
  }),
  EffectSchema.Struct({
    ...hostDoneAnswerViewSchema.members[1].fields,
    anotherAccount: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  }),
]);

export type ThisMacHostSetAnswerView = typeof thisMacHostSetAnswerViewSchema.Type;

/** What turning Run agents on this Mac on or off says: whether it is on, and, turning it off, whether its agents' folders go with it. */
export const thisMacHostSetParamsSchema = EffectSchema.Struct({
  on: EffectSchema.Boolean,
  deleteFolders: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/** The account's own provider keys, as the window hears them read, saved, or removed: the keys as they stand, or why there are none. */
export const providerKeysAnswerViewSchema = answerView(accountContract.providerKeys);

export type ProviderKeysAnswerView = typeof providerKeysAnswerViewSchema.Type;

/**
 * Codex's device-code login begun, as the window hears it: the code to
 * enter, where, how often to ask again, and when it lapses; or why there is
 * none. What claims the sign-in stays on the service.
 */
export const chatGptDeviceStartAnswerViewSchema = answerView(
  accountContract.startChatGptDeviceLogin,
);

export type ChatGptDeviceStartAnswerView = typeof chatGptDeviceStartAnswerViewSchema.Type;

/** A device-code login canceled, as the window names it: by the login its start answered. */
export const chatGptDeviceLoginParamsSchema = chatGptDeviceLoginRequestSchema;

export type ChatGptDeviceLoginParams = typeof chatGptDeviceLoginParamsSchema.Type;

/** No interval the service names is longer; one past it is none of its. */
const CHATGPT_DEVICE_INTERVAL_MAX_SECONDS = 60;

/** A device-code login waited on, as the window names it: the login its start answered, and how often its start said to ask after it. */
export const chatGptDeviceWaitParamsSchema = EffectSchema.Struct({
  ...chatGptDeviceLoginRequestSchema.fields,
  intervalSeconds: EffectSchema.Int.check(
    EffectSchema.isGreaterThan(0),
    EffectSchema.isLessThanOrEqualTo(CHATGPT_DEVICE_INTERVAL_MAX_SECONDS),
  ),
});

/** How a device-code login stands, as the window hears a wait or a cancel end: its outcome, a failure's fixed sentence, and the keys once connected; or why there is no answer. */
export const chatGptDevicePollAnswerViewSchema = answerView(accountContract.pollChatGptDeviceLogin);

export type ChatGptDevicePollAnswerView = typeof chatGptDevicePollAnswerViewSchema.Type;

/** A Google AI plan's login begun, as the window hears it: the login to wait on, how often to ask after it, and when it lapses; or why there is none. */
export const geminiPlanStartAnswerViewSchema = answerView(accountContract.startGeminiPlanLogin);

export type GeminiPlanStartAnswerView = typeof geminiPlanStartAnswerViewSchema.Type;

/** A Google AI plan's login begun, as the window names it: where the plan it connects lands, or nothing to replace the account's first. */
export const geminiPlanStartParamsSchema = EffectSchema.UndefinedOr(
  geminiPlanLoginStartRequestSchema,
);

export type GeminiPlanStartParams = typeof geminiPlanStartParamsSchema.Type;

/** A Google AI plan's login canceled, as the window names it: by the login its start answered. */
export const geminiPlanLoginParamsSchema = geminiPlanLoginRequestSchema;

export type GeminiPlanLoginParams = typeof geminiPlanLoginParamsSchema.Type;

/** The code Google showed, as the window hands it to the login's `agy`: once, with the login it is for. */
export const geminiPlanCodeParamsSchema = geminiPlanLoginCodeRequestSchema;

export type GeminiPlanCodeParams = typeof geminiPlanCodeParamsSchema.Type;

/**
 * A Google AI plan's login waited on, as the window names it: the login, how
 * often its start said to ask after it, and the outcome the window draws,
 * which the wait ends once the login has moved past.
 */
export const geminiPlanWaitParamsSchema = EffectSchema.Struct({
  ...geminiPlanLoginRequestSchema.fields,
  intervalSeconds: EffectSchema.Int.check(
    EffectSchema.isGreaterThan(0),
    EffectSchema.isLessThanOrEqualTo(CHATGPT_DEVICE_INTERVAL_MAX_SECONDS),
  ),
  /** Only an outcome the login moves on from, since one settled never moves and its wait would never end. */
  since: EffectSchema.Literals([
    GEMINI_PLAN_LOGIN.STARTING,
    GEMINI_PLAN_LOGIN.AWAITING_CODE,
    GEMINI_PLAN_LOGIN.SIGNING_IN,
  ]),
});

/** How a Google AI plan's login stands, as the window hears a wait, a code, or a cancel end; or why there is no answer. */
export const geminiPlanPollAnswerViewSchema = answerView(accountContract.pollGeminiPlanLogin);

export type GeminiPlanPollAnswerView = typeof geminiPlanPollAnswerViewSchema.Type;

/** Saving a key, as the window asks it: the provider and the key, once. */
export const providerKeySaveParamsSchema = providerKeySaveRequestSchema;

export type ProviderKeySaveParams = typeof providerKeySaveParamsSchema.Type;

/** Removing a key, as the window asks it: the provider, the kind where it is no API key, and the subscription where it is not the first of its kind. */
export const providerKeyRemoveParamsSchema = EffectSchema.Struct({
  provider: EffectSchema.Literals(Object.values(PROVIDER_KEY_PROVIDER)),
  kind: EffectSchema.optionalKey(providerKeyKindSchema),
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
});

export type ProviderKeyRemoveParams = typeof providerKeyRemoveParamsSchema.Type;

/** Turning a plan's default for the account's coding agents, as the window asks it: the provider, the plan's kind, and on or off. */
export const providerKeyForAgentsParamsSchema = providerKeyForAgentsRequestSchema;

export type ProviderKeyForAgentsParams = typeof providerKeyForAgentsParamsSchema.Type;

/** Spending one of a ChatGPT plan's reset credits, as the window asks it: the plan, and the press's key. */
export const providerKeyResetCreditParamsSchema = providerKeyResetCreditRequestSchema;

export type ProviderKeyResetCreditParams = typeof providerKeyResetCreditParamsSchema.Type;

/** Checking a plan's usage again now, as the window asks it: the plan. */
export const planUsageRefreshParamsSchema = planUsageRefreshRequestSchema;

export type PlanUsageRefreshParams = typeof planUsageRefreshParamsSchema.Type;

/** Naming a subscription, as the window asks it: which one, and its name or none for its default. */
export const subscriptionLabelParamsSchema = subscriptionLabelRequestSchema;

export type SubscriptionLabelParams = typeof subscriptionLabelParamsSchema.Type;

/** Reordering a kind's subscriptions, as the window asks it: their ids, the first paying first. */
export const subscriptionOrderParamsSchema = subscriptionOrderRequestSchema;

export type SubscriptionOrderParams = typeof subscriptionOrderParamsSchema.Type;

/** Codex's device-code login begun, as the window asks it: whether it adds a plan rather than replacing the first; nothing where it replaces. */
export const chatGptDeviceStartParamsSchema = EffectSchema.UndefinedOr(
  chatGptDeviceStartRequestSchema,
);

export type ChatGptDeviceStartParams = typeof chatGptDeviceStartParamsSchema.Type;

/** The member's own GitHub token, as the window hears it read, saved, or removed: what it is, or why there is no answer. */
export const githubTokenAnswerViewSchema = answerView(githubTokenContract.read);

export type GitHubTokenAnswerView = typeof githubTokenAnswerViewSchema.Type;

/** Saving a token, as the window asks it: the token, once. */
export const githubTokenSaveParamsSchema = githubTokenSaveRequestSchema;

export type GitHubTokenSaveParams = typeof githubTokenSaveParamsSchema.Type;

/** Which of the account's own sounds a read or a removal names. */
export const soundIdParamsSchema = EffectSchema.Struct({ id: soundIdSchema });

export type SoundIdParams = typeof soundIdParamsSchema.Type;

/** One of the account's own sounds' clips, as the window hears it read: its bytes in base64 under its type with their hash, null where the account keeps no such sound, or why there is no answer. The host fetched it under the account, so the window holds no bearer and no address. */
export const soundClipAnswerViewSchema = answerView(accountContract.sound);

export type SoundClipAnswerView = typeof soundClipAnswerViewSchema.Type;

/** A sound added, as Settings asks it: its name, the clip as a `data:` URL, never its file's name, and the sound to play it as at once, where the press was a sound's. */
export const soundAddParamsSchema = soundAddRequestSchema;

export type SoundAddParams = typeof soundAddParamsSchema.Type;

/** A sound added, as the window hears it: the sound kept, or why there is no answer. */
export const soundAddAnswerViewSchema = answerView(accountContract.addSound);

export type SoundAddAnswerView = typeof soundAddAnswerViewSchema.Type;

/** A sound renamed, as Settings asks it. */
export const soundRenameParamsSchema = soundRenameRequestSchema;

export type SoundRenameParams = typeof soundRenameParamsSchema.Type;

/** A sound renamed or removed, as the window hears it: the sound as it now stands, null where it is gone, or why there is no answer. */
export const soundStateViewSchema = answerView(accountContract.renameSound);

export type SoundStateView = typeof soundStateViewSchema.Type;

/** Which of the account's sounds one of its two sounds plays, as Settings asks it. */
export const soundChoiceParamsSchema = soundChoiceRequestSchema;

export type SoundChoiceParams = typeof soundChoiceParamsSchema.Type;

/** A choice, as the window hears it: the sound the slot now plays, or why there is no answer. */
export const soundChoiceAnswerViewSchema = answerView(accountContract.chooseSound);

export type SoundChoiceAnswerView = typeof soundChoiceAnswerViewSchema.Type;

/** One of the account's view choices kept or forgotten, as a surface asks it. */
export const viewChoiceWriteParamsSchema = viewChoiceWriteSchema;

export type ViewChoiceWriteParams = typeof viewChoiceWriteParamsSchema.Type;

/** A view choice's write, as the window hears it: the transaction it committed in, or why there is no answer. */
export const viewChoiceWrittenViewSchema = answerView(accountContract.writeViewChoice);

export type ViewChoiceWrittenView = typeof viewChoiceWrittenViewSchema.Type;

/** A workspace's memories, as the window hears one forgotten: the memories as they stand, or why there are none. */
export const memoriesAnswerViewSchema = answerView(accountContract.forgetMemory);

export type MemoriesAnswerView = typeof memoriesAnswerViewSchema.Type;

/** Holding a workspace's memories, or reading them again, as the window asks it: the workspace Settings shows, and the Manager whose own memories it shows in the workspace's place, where it names one. */
export const memoriesFollowParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  [MEMORY_QUERY.MANAGER_ID]: memoryManagerIdSchema,
});

export type MemoriesFollowParams = typeof memoriesFollowParamsSchema.Type;

/** Forgetting a memory, as the window asks it: its workspace, the memory's id, and the Manager it was kept for alone, where it names one. */
export const memoryForgetParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  id: memoryIdSchema,
  [MEMORY_QUERY.MANAGER_ID]: memoryManagerIdSchema,
});

export type MemoryForgetParams = typeof memoryForgetParamsSchema.Type;

/** A memory kept in the member's own words, or one corrected in place where it names the memory it `replaces`, as Settings asks it. */
export const memorySaveParamsSchema = memorySaveRequestSchema;

export type MemorySaveParams = typeof memorySaveParamsSchema.Type;

/**
 * Why a keep kept nothing, apart from the coding-agent calls' failures: the
 * member has Memory off (`memory-off`), the workspace or the memory it
 * replaces names nothing (`not-found`), its words look like a credential
 * (`memory-credential`), the workspace holds all it may (`memory-full`), the
 * method refused (`method-not-allowed`), which a save's POST never meets, or
 * no answer at all (`unanswered`).
 */
export const MEMORY_SAVE_FAILURE = failureSetOf({ saveMemory: accountContract.saveMemory });

/** A keep, as the window hears it: what it came to and the memory as it then stands, or why nothing was kept. */
export const memorySaveAnswerViewSchema = answerView(accountContract.saveMemory);

export type MemorySaveAnswerView = typeof memorySaveAnswerViewSchema.Type;

/** The commands the account always allows its coding agents to run, as the window hears them read: the list, the earliest added first, or why there is no answer. */
const allowedCommandsAnswerViewSchema = answerView(accountContract.allowedCommands);

export type AllowedCommandsAnswerView = typeof allowedCommandsAnswerViewSchema.Type;

/**
 * One write of the account's always-allowed commands, as Settings asks it:
 * a command's first words added by hand (`add`), one's first words
 * replaced by others typed by hand (`edit`, to `to`), or one removed by its
 * first words (`remove`). The host finds an edited or removed command on
 * the list it holds by its words, so a removal taken back and asked again
 * names the command rather than an id the take-back replaced.
 */
export const allowedCommandWriteParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({ add: CommandPrefixSchema }),
  EffectSchema.Struct({ edit: CommandPrefixSchema, to: CommandPrefixSchema }),
  EffectSchema.Struct({ remove: CommandPrefixSchema }),
]);

export type AllowedCommandWriteParams = typeof allowedCommandWriteParamsSchema.Type;

/**
 * Why a write of the always-allowed commands changed nothing: the list
 * holds all it may (`allowed-commands-full`), or no answer at all
 * (`unanswered`), among the failures every account call may answer.
 */
export const ALLOWED_COMMANDS_WRITE_FAILURE = failureSetOf({
  addAllowedCommand: accountContract.addAllowedCommand,
});

/** A write, as the window hears it: the list as it then stands, or why nothing changed. */
export const allowedCommandsWriteAnswerViewSchema = answerView(accountContract.addAllowedCommand);

export type AllowedCommandsWriteAnswerView = typeof allowedCommandsWriteAnswerViewSchema.Type;

/** Writing the default, as the window asks it: the choice to keep. */
export const agentDefaultWriteParamsSchema = modelChoiceSchema;

/** Writing whose API key chapters run on, as the window asks it: the provider to keep, one whose key buys a model call. */
export const chaptersProviderWriteParamsSchema = EffectSchema.Struct({
  provider: modelApiProviderSchema,
});

export type ChaptersProviderWriteParams = typeof chaptersProviderWriteParamsSchema.Type;

/** One task's agents, as the window asks them: the task, and whether the archived agents are listed among the rest. */
export const agentListParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  includeArchived: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/** A workspace's agents asked for, narrowed to one repository where one is named: what an automation's Same agent is chosen from. */
export const agentWorkspaceListParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  repository: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  /** Only the agents whose shown name (`agentName`) or task's name holds these words, whatever their case. */
  words: EffectSchema.optionalKey(
    EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_SEARCH_CHARS)),
  ),
  /** Lists the archived agents among the rest, each carrying its `archivedAt`. */
  includeArchived: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentWorkspaceListParams = typeof agentWorkspaceListParamsSchema.Type;

/** One task's agents, as the window hears them: each with its status, in the order started, or why there is no list. */
export const agentListAnswerViewSchema = answerView(agentsContract.listOfTask);

export type AgentListAnswer = typeof agentListAnswerViewSchema.Type;

/**
 * Starting an agent, as the window asks it: the task, and the Start request
 * the service takes; or, for a Start from another agent, no task, the new
 * agent going on that agent's task. A Start naming neither a task nor an agent to start from starts
 * nowhere, and is refused.
 */
export const agentStartParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  ...agentStartRequestFields,
}).check(EffectSchema.makeFilter(({ taskId, from }) => taskId !== undefined || from !== undefined));

export type AgentStartParams = typeof agentStartParamsSchema.Type;

/** An agent started, messaged, or stopped, as the window hears it: the agent as it then stands, or why it was not. */
export const agentAgentAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    agent: agentSummarySchema,
    txid: agentAnswerSchema.fields.txid,
    /** That a message sent waits in the agent's queue while its first launch boots, rather than in its transcript; absent for every other answer. */
    queued: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  }),
  EffectSchema.Struct({
    ...failedReaching.fields,
    /** That a message sent in place of a line took the agent back to just before it, but was not delivered, so sending it again only sends; absent for every other answer. */
    rewound: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  }),
]);

export type AgentAgentAnswer = typeof agentAgentAnswerSchema.Type;

/** Why the service did not take a message sent to an agent, as the window hears it. */
export type AgentMessageRefusal = Extract<AgentAgentAnswer, { readonly failure: unknown }>;

/**
 * A message of the member's to an agent, as the host draws it from the
 * moment it is sent until the service's row for it lands in the transcript,
 * or, refused, until the member sends it again or lets it go: the one record
 * every window draws the line from (`@repo/host`'s `agent-queue-writes.ts`),
 * so a message stands in exactly one place, its queue or its transcript,
 * through every step between.
 */
export interface SendingMessage {
  /** The id the service writes its row under (`sentLineId` of its send key), which the line is drawn under, so the row lands in its place. */
  readonly id: string;
  /** The key it went under, which Retry sends it under again, so it reaches the agent once. */
  readonly clientKey: string;
  readonly text: string;
  /** Its files, by the ids the window keeps their bytes under, as a queued message's are. */
  readonly files?: QueuedMessage["files"];
  /** Epoch milliseconds it was sent, drawn under it at once. */
  readonly sentAt: number;
  /** Whether a turn ran as it went, so it steers that turn rather than opening one. */
  readonly steers: boolean;
  /** The member's line it went in place of, by its message id, which the agent is taken back to just before first; none for a line sent after the rest. */
  readonly rewinds?: string;
  /** Whether the agent's files go back too as it is taken back. */
  readonly restoresFiles?: boolean;
  /** The agent's task, whose row is marked while it stands refused; none for an agent with no task. */
  readonly taskId?: string;
  /** The account that sent it, whose windows alone draw it; none for one sent while nobody was signed in. */
  readonly sentBy?: string;
  /** The line drawn in place of its words, where they are notes on a page (`messageCommentSchema`); none for a typed message. */
  readonly comment?: MessageComment;
  /** Why the service did not take it, where it did not; none while it is on its way. */
  readonly refused?: AgentMessageRefusal;
}

/** A message handed to an agent, as the host hears the service answer it: the agent, and the transaction that wrote its row where one did; or why there is none. */
const agentMessageAnswerViewSchema = answerView(messagesContract.send);

export type AgentMessageAnswerView = typeof agentMessageAnswerViewSchema.Type;

/** A person's message to a Manager's chat, as the host hears the service answer it: as a message's answer, and the id the chat holds it under; or why there is none. */
export const agentChatSendAnswerViewSchema = answerView(messagesContract.chatSend);

export type AgentChatSendAnswerView = typeof agentChatSendAnswerViewSchema.Type;

/** A person's message to a Manager's chat, as the window asks it: the Manager, and the message as its composer sends it (`agentChatSendRequestSchema`). */
export const agentChatSendParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentChatSendRequestSchema.fields,
});

export type AgentChatSendParams = typeof agentChatSendParamsSchema.Type;

/** Why the service did not take a person's message to a Manager's chat, as the window hears it. */
export type ManagerChatRefusal = Extract<AgentChatSendAnswerView, { readonly failure: unknown }>;

/**
 * A person's message to a Manager's chat, as the host draws it on the chat
 * (`@repo/host`'s `manager-chat-follow.ts`) from the moment it is sent until
 * the chat's row written under its key lands, or, refused, until the person sends it again
 * under its key or lets it go: the one record every window draws the
 * message on its way from.
 */
export interface ManagerChatSending {
  /** The key it went under, which Retry sends it under again, so it reaches the chat once. */
  readonly clientKey: string;
  readonly text: string;
  /** Its files, as the send carried them. */
  readonly attachments?: AgentChatSendParams["attachments"];
  /** Epoch milliseconds it was sent, drawn under it at once. */
  readonly sentAt: number;
  /** The root of the thread it replies in, where it does, which a page draws it on its way in; none for a message of the chat itself. */
  readonly threadRoot?: string;
  /** The account that sent it, whose windows alone draw it; none for one sent while nobody was signed in. */
  readonly sentBy?: string;
  /** Why the service did not take it, where it did not; none while it is on its way. */
  readonly refused?: ManagerChatRefusal;
}

/** A person's message to a Manager's chat the service refused, let go from its Delete or its Edit, as the window asks it: the Manager, and the key it went under. */
export const managerChatUnsendParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  clientKey: EffectSchema.NonEmptyString,
});

export type ManagerChatUnsendParams = typeof managerChatUnsendParamsSchema.Type;

/** A member's reaction given a message of a Manager's chat, or taken off it, as the window asks it: the Manager, the message, the reaction as the service takes it (`managerChatReactRequestSchema`), and its emoji, which the host draws it by until the chat's read carries it and never sends. */
export const managerChatReactParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  ...managerChatReactRequestSchema.fields,
  emoji: EffectSchema.optionalKey(EffectSchema.String),
});

export type ManagerChatReactParams = typeof managerChatReactParamsSchema.Type;

/** A member's reaction to a message of a Manager's chat, as the host hears the service answer it: whether it changed what stood, or why it was not taken. */
export const managerChatReactAnswerViewSchema = answerView(messagesContract.chatReact);

export type ManagerChatReactAnswerView = typeof managerChatReactAnswerViewSchema.Type;

/** A member's edit of their own message of a Manager's chat, as the window asks it: the Manager, the message, and the edit as the service takes it (`managerChatEditRequestSchema`). */
export const managerChatEditParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  ...managerChatEditRequestSchema.fields,
});

export type ManagerChatEditParams = typeof managerChatEditParamsSchema.Type;

/** A member's edit of a message of a Manager's chat, as the host hears the service answer it: whether it changed the words, or why it was not taken. */
export const managerChatEditAnswerViewSchema = answerView(messagesContract.chatEdit);

export type ManagerChatEditAnswerView = typeof managerChatEditAnswerViewSchema.Type;

/**
 * One change of an agent's queue, as the window asks it: the agent, the
 * change, and for a message queued or edited with files, the ids the window
 * keeps each file's bytes under, in order, which the host draws the message's
 * files by until the service's queue names its own.
 */
export const agentQueueParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  change: agentQueueChangeSchema,
  pictures: EffectSchema.optionalKey(
    EffectSchema.Array(wireUuidSchema).check(
      EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS),
    ),
  ),
});

export type AgentQueueParams = typeof agentQueueParamsSchema.Type;

/** A change of an agent's queue, as the window hears the service answer it: the queue as it then stands, or why it did not change. */
export const agentQueueAnswerViewSchema = answerView(messagesContract.queue);

export type AgentQueueAnswerView = typeof agentQueueAnswerViewSchema.Type;

/** An agent deleted for good, as the window hears it: that it was, or why it was not. */
export const agentDeleteAnswerViewSchema = answerView(agentsContract.delete, {
  as: AGENT_DELETE_RENAMES,
});

export type AgentDeleteAnswerView = typeof agentDeleteAnswerViewSchema.Type;

/** An ask answered, as the window hears it: how the ask then stands, or why it was not answered, an ask settled already naming how it stands. */
export const agentApprovalAnswerViewSchema = answerView(agentsContract.answerApproval);

export type AgentApprovalAnswerView = typeof agentApprovalAnswerViewSchema.Type;

/** An agent on screen kept warm, as the window hears it: that the service took the call, or why not. */
export const agentWarmAnswerViewSchema = answerView(agentsContract.warm);

export type AgentWarmAnswerView = typeof agentWarmAnswerViewSchema.Type;

/** One of an agent's repository's run actions, as the window names it: the agent, and the action by its id. */
export const agentRunActionParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  actionId: EffectSchema.NonEmptyString,
});

/** A run action run, as the window hears it: the shell that runs it, or why it did not run. */
export const agentRunActionAnswerViewSchema = answerView(agentsContract.runAction);

export type AgentRunActionAnswerView = typeof agentRunActionAnswerViewSchema.Type;

/** A run action's shell interrupted, as the window hears it: the agent's shells as they then stand, or why it was not. */
export const agentRunActionStopAnswerViewSchema = answerView(agentsContract.stopRunAction);

export type AgentRunActionStopAnswerView = typeof agentRunActionStopAnswerViewSchema.Type;

/** A button in an agent's reply read, as the window hears it: the button, or why it is not drawn. */
export const replyButtonAnswerViewSchema = answerView(agentsContract.readButton);

export type ReplyButtonAnswerView = typeof replyButtonAnswerViewSchema.Type;

/** A button in an agent's reply pressed, as the window hears it: the button as its press then stands, or why the press was refused. */
export const replyButtonPressAnswerViewSchema = answerView(agentsContract.pressButton);

export type ReplyButtonPressAnswerView = typeof replyButtonPressAnswerViewSchema.Type;

/** The button in an agent's reply an act names: the agent whose reply holds it, and the button. */
export const replyButtonParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  buttonId: EffectSchema.String,
});

export type ReplyButtonParams = typeof replyButtonParamsSchema.Type;

/** A suggestion in an agent's reply sent from its draft: the button, and what the member sent. */
export const replyButtonPressParamsSchema = EffectSchema.Struct({
  ...replyButtonParamsSchema.fields,
  sent: replyButtonSentSchema,
});

export type ReplyButtonPressParams = typeof replyButtonPressParamsSchema.Type;

/** One agent's transcript past a cursor, as the window asks it: the agent, and where the window stands; or, naming the delegation call that started one, a worker's transcript under the agent. */
export const agentMessagesParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  after: EffectSchema.NonEmptyString,
  callId: EffectSchema.optionalKey(agentCallIdSchema),
});

export type AgentMessagesParams = typeof agentMessagesParamsSchema.Type;

/** The transcript past the cursor, as the window hears it: the page and the cursor to read on from, or why there is none. */
export const agentMessagesAnswerViewSchema = EffectSchema.Union([
  agentMessagesAnswerSchema,
  failed,
]);

export type AgentMessagesAnswerView = typeof agentMessagesAnswerViewSchema.Type;

/** Whose transcript a window follows: a coding agent's, or a worker's of it. */
export const TRANSCRIPT_KIND = {
  AGENT: "agent",
} as const;

/** One transcript as a window follows it: an agent's own, or one of its workers' by the delegation call that started it. */
export const agentTranscriptKeySchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(TRANSCRIPT_KIND.AGENT),
  agentId: EffectSchema.NonEmptyString,
  callId: EffectSchema.optionalKey(agentCallIdSchema),
});

export type AgentTranscriptKey = typeof agentTranscriptKeySchema.Type;

/**
 * A followed transcript's page as the host's follow tells it, with where the
 * agent stands as it was read; or why there is none. The follow opens with
 * the transcript's `newest` page, which carries `before`, where the next
 * older page is read below (absent where nothing older stands), and each
 * later page is what moved past the last. `caughtUp` says the page came
 * back short, so every message written by then is told; the newest page is
 * told not caught up, since what was written past its cursor is read next.
 */
const agentTranscriptPageSchema = EffectSchema.Union([
  EffectSchema.Struct({
    ...agentMessagesAnswerSchema.fields,
    newest: EffectSchema.optionalKey(EffectSchema.Literal(true)),
    before: EffectSchema.optionalKey(agentBeforeSchema),
    caughtUp: EffectSchema.Boolean,
  }),
  failed,
]);

export type AgentTranscriptPage = typeof agentTranscriptPageSchema.Type;

/** The page of a followed transcript below the oldest message a window holds, as the window asks it: the transcript, and the `before` its last page named. */
export const agentTranscriptOlderParamsSchema = EffectSchema.Struct({
  ...agentTranscriptKeySchema.fields,
  before: agentBeforeSchema,
});

export type AgentTranscriptOlderParams = typeof agentTranscriptOlderParamsSchema.Type;

/**
 * An older page of a held transcript, or of a held Manager's chat, as the
 * window hears it read: whether the host laid it past the messages it
 * holds, which it does only while they still begin where the window asked;
 * or why it was not read.
 */
export const agentTranscriptOlderAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ landed: EffectSchema.Boolean }),
  failed,
]);

export type AgentTranscriptOlderAnswer = typeof agentTranscriptOlderAnswerSchema.Type;

/** The page of a held Manager's chat older than the messages it holds, as the window asks it: the agent, and the `seq` the page stands before, which the held chat names (`ManagerChatPageView.before`). */
export const managerChatOlderParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  before: countedNumber,
});

/**
 * Messaging an agent, as the window asks it: the agent, and the message
 * request the service takes, its key the window's own; and what the host
 * draws the message by while it is on its way, which the service is never
 * sent: the ids the window keeps each file's bytes under, in order, whether
 * a turn runs that it steers, the agent's task, which marks the task's row
 * while the message stands refused, and the member's line it goes in place of,
 * which the host takes the agent back to just before first, its files back
 * too where `restoreFiles` says.
 */
export const agentMessageParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentMessageRequestSchema.fields,
  pictures: EffectSchema.optionalKey(
    EffectSchema.Array(wireUuidSchema).check(
      EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS),
    ),
  ),
  steers: EffectSchema.optionalKey(EffectSchema.Boolean),
  taskId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  rewinds: EffectSchema.optionalKey(
    EffectSchema.Struct({
      messageId: EffectSchema.NonEmptyString,
      restoreFiles: EffectSchema.optionalKey(EffectSchema.Boolean),
    }),
  ),
});

export type AgentMessageParams = typeof agentMessageParamsSchema.Type;

/** One agent's model and effort changed for its next step, as the window asks it: the agent and the choice. */
export const agentChooseParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...modelChoiceSchema.fields,
});

export type AgentChooseParams = typeof agentChooseParamsSchema.Type;

/** One agent renamed, as the window asks it: the agent and the title, empty to clear it. */
export const agentRenameParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentRenameRequestSchema.fields,
});

export type AgentRenameParams = typeof agentRenameParamsSchema.Type;

/** One agent's MCP servers switched, as the window asks it: the agent and the whole list of those off. */
export const agentServersParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentServersRequestSchema.fields,
});

export type AgentServersParams = typeof agentServersParamsSchema.Type;

/** One agent's permission mode changed for its next turn, as the window asks it: the agent and the mode. */
export const agentPermissionModeParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentPermissionModeRequestSchema.fields,
});

export type AgentPermissionModeParams = typeof agentPermissionModeParamsSchema.Type;

/** A Manager's face changed, as the window asks it: the agent and the face picked. */
export const agentFaceParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentFaceRequestSchema.fields,
});

export type AgentFaceParams = typeof agentFaceParamsSchema.Type;

/** A Manager's instructions written whole, as the window asks it: the agent and the text, empty clearing them. */
export const agentInstructionsParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentInstructionsRequestSchema.fields,
});

export type AgentInstructionsParams = typeof agentInstructionsParamsSchema.Type;

/** One ask of an agent answered, as the window asks it: the agent, the ask, and the answer with a denial's words. */
export const agentApprovalAnswerParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  approvalId: EffectSchema.NonEmptyString,
  ...approvalAnswerRequestSchema.fields,
});

/** One agent archived or brought back, as the window asks it: the agent, and which. */
export const agentArchiveParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentArchiveRequestSchema.fields,
});

export type AgentArchiveParams = typeof agentArchiveParamsSchema.Type;

/** One agent pinned or unpinned, as the window asks it: the agent and which. */
export const agentPinParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentPinRequestSchema.fields,
});

export type AgentPinParams = typeof agentPinParamsSchema.Type;

/** A message of a Manager's chat Mark unread is asked from: its id, which the service reads it by, and when it was sent, which the reader's mark is drawn just before until the service answers. */
export const agentUnreadFromSchema = EffectSchema.Struct({
  messageId: EffectSchema.NonEmptyString,
  sentAt: countedNumber,
});

/** A look at a Manager's chat, or Mark unread from one of its messages (`unreadFrom`), as the window names it to move the reader's own mark (`read-mark.ts`); naming a thread (`thread`, its root message's id) moves the reader's mark of that thread alone. */
export const agentMarkReadParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  readMark: readMarkSchema,
  unreadFrom: EffectSchema.optionalKey(agentUnreadFromSchema),
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentMarkReadParams = typeof agentMarkReadParamsSchema.Type;

/** The reader's reminder on one thread of a Manager's chat (`thread`, its root message's id) set for an instant, in epoch milliseconds, on the message of it `messageId` names or on the thread as a whole, or cleared where `until` is null; whether it is read stands as it was. */
export const agentRemindThreadParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  thread: EffectSchema.NonEmptyString,
  until: EffectSchema.NullOr(countedNumber),
  messageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentRemindThreadParams = typeof agentRemindThreadParamsSchema.Type;

/** The reader's reminder on a thread set or cleared, as the window hears it: the thread's id and when the reminder comes due, or why there is no answer. */
export const agentRemindThreadViewSchema = answerView(agentsContract.remindThread, {
  as: AGENT_INBOX_WRITE_RENAMES,
});

export type AgentRemindThreadView = typeof agentRemindThreadViewSchema.Type;

/** One agent, as the window names it to stop or to delete. */
export const agentStopParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

/** An agent's chat said shown or hidden by the window or device showing it (`agentChatHoldSchema`), or a bare warm as a build older than the hold asks. */
export const agentWarmParamsSchema = EffectSchema.Struct({
  ...agentStopParamsSchema.fields,
  chat: EffectSchema.optionalKey(agentChatHoldSchema.fields.chat),
  holder: EffectSchema.optionalKey(agentChatHoldSchema.fields.holder),
});

/** One agent taken back to just before one of the developer's lines, as the window names the line by its message id. */
export const agentRewindParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  /** Whether the agent's files go back too, to the snapshot its runner took before the turn the line opened. */
  restoreFiles: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentRewindParams = typeof agentRewindParamsSchema.Type;

/** A message of the member's the service refused, let go, as the window names it: the agent, and the id its line is drawn under. */
export const agentUnsendParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  lineId: EffectSchema.NonEmptyString,
});

export type AgentUnsendParams = typeof agentUnsendParamsSchema.Type;

/** One agent, as the window asks to read it whole by its id. */
export const agentPageParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

/** One agent as its own page, as the window hears it: the agent, or why there is no answer. */
export const agentPageAnswerViewSchema = answerView(agentsContract.read);

export type AgentPageAnswerView = typeof agentPageAnswerViewSchema.Type;

/** One agent, as the window asks what it published. */
export const agentPullRequestParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

/** What a read of one turn's changes names: the agent, and the developer's line that opened the turn. */
export const agentTurnChangesParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
});

/** The parts of a pull request its Pull request tab holds, each a read of its own: the pull request itself, its checks, its conversation, the pull request as GitHub holds it with its branch, what its reviewer and label pickers offer, and which of its files the member marked viewed. */
export const PULL_REQUEST_PART = {
  PULL_REQUEST: "pullRequest",
  CHECKS: "checks",
  CONVERSATION: "conversation",
  PUBLISHED: "published",
  REVIEW_OPTIONS: "reviewOptions",
  VIEWED: "viewed",
} as const;

export type PullRequestPart = (typeof PULL_REQUEST_PART)[keyof typeof PULL_REQUEST_PART];

/** What the agent published, as the window hears it: its branch and pull request as GitHub holds them, or why there is no answer. */
const agentPullRequestAnswerViewSchema = answerView(agentPullRequestsContract.pullRequest, {
  as: AGENT_NOT_FOUND_RENAMES,
});

export type AgentPullRequestAnswerView = typeof agentPullRequestAnswerViewSchema.Type;

/** One agent's changes, as the window hears them: its pull request's files, why there are none yet, or why there is no answer. */
export const agentChangesAnswerViewSchema = answerView(agentsContract.changes, {
  as: AGENT_NOT_FOUND_RENAMES,
});

export type AgentChangesAnswerView = typeof agentChangesAnswerViewSchema.Type;

/** The files one of an agent's turns changed, as the window hears them: the files, or why there are none to draw, a snapshot gone and a Mac away among the whys. */
export const agentTurnChangesAnswerViewSchema = answerView(agentsContract.turnChanges);

export type AgentTurnChangesAnswerView = typeof agentTurnChangesAnswerViewSchema.Type;

/** One agent's pull request itself as its overview draws it, as the window hears it: the pull request, why there is none yet, or why there is no answer. */
const agentOverviewPullRequestAnswerViewSchema = answerView(
  agentPullRequestsContract.overviewPullRequest,
  {
    as: AGENT_NOT_FOUND_RENAMES,
  },
);

export type AgentOverviewPullRequestAnswerView =
  typeof agentOverviewPullRequestAnswerViewSchema.Type;

/** The checks on one agent's pull request's head, as the window hears them: the checks, why there are none yet, or why there is no answer. */
const agentOverviewChecksAnswerViewSchema = answerView(agentPullRequestsContract.overviewChecks, {
  as: AGENT_NOT_FOUND_RENAMES,
});

export type AgentOverviewChecksAnswerView = typeof agentOverviewChecksAnswerViewSchema.Type;

/** One agent's pull request's conversation, as the window hears it: the conversation, why there is none yet, or why there is no answer. */
const agentOverviewConversationAnswerViewSchema = answerView(
  agentPullRequestsContract.overviewConversation,
  {
    as: AGENT_NOT_FOUND_RENAMES,
  },
);

export type AgentOverviewConversationAnswerView =
  typeof agentOverviewConversationAnswerViewSchema.Type;

/** Which of our own tools an agent is offered and where its `run_on_mac` stands, as the window hears it: the answer, or why there is none. */
const agentWorkspaceToolsAnswerViewSchema = answerView(agentsContract.workspaceTools);

export type AgentWorkspaceToolsAnswerView = typeof agentWorkspaceToolsAnswerViewSchema.Type;

/** An agent's default machine set, as the window hears it: its tools as they then stand, or why it is unchanged. */
export const agentDefaultMachineAnswerViewSchema = answerView(agentsContract.setDefaultMachine);

export type AgentDefaultMachineAnswerView = typeof agentDefaultMachineAnswerViewSchema.Type;

/** One agent's default machine set, as the window asks it: the agent, and the machine by its id. */
export const agentDefaultMachineParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  machineId: EffectSchema.NonEmptyString,
});

/** How GitHub took a change to an agent's pull request, as the window hears it: made, the member to sign in with GitHub again, GitHub's refusal in its words, or why there is no answer. */
export const agentPullRequestWriteAnswerViewSchema = answerView(agentPullRequestsContract.action, {
  as: PULL_REQUEST_WRITE_VIEW_RENAMES,
});

export type AgentPullRequestWriteAnswerView = typeof agentPullRequestWriteAnswerViewSchema.Type;

/** Which of an agent's pull request's files the member marked viewed on GitHub, as the window hears it: each file's mark, the member to sign in with GitHub again, GitHub's refusal in its words, or why there is no answer. */
const agentPullRequestViewedAnswerViewSchema = answerView(agentPullRequestsContract.viewed, {
  as: PULL_REQUEST_WRITE_VIEW_RENAMES,
});

export type AgentPullRequestViewedAnswerView = typeof agentPullRequestViewedAnswerViewSchema.Type;

/** A dictated clip, as the window asks for its words: the clip once, its length, and the words to listen for. */
export const dictationTranscribeParamsSchema = dictationRequestSchema;

export type DictationTranscribeParams = typeof dictationTranscribeParamsSchema.Type;

/** A dictated clip's words, as the window hears them: the text, or why there is none. */
export const dictationTranscribeAnswerViewSchema = answerView(dictationContract.transcribe);

export type DictationTranscribeAnswerView = typeof dictationTranscribeAnswerViewSchema.Type;

/** A voice call to open, as the window asks for it: the agent, the voice, and its peer's SDP offer. */
export const voiceSessionParamsSchema = voiceSessionRequestSchema;

export type VoiceSessionParams = typeof voiceSessionParamsSchema.Type;

/** The opened call, as the window hears it: its id and the SDP answer, or why there is none. */
export const voiceSessionAnswerViewSchema = answerView(voiceContract.open);

export type VoiceSessionAnswerView = typeof voiceSessionAnswerViewSchema.Type;

/** The phone the app runs on, as it registers itself for pushes: its APNs token, its build's gateway, and its app. */
export const pushDeviceRegisterParamsSchema = pushDeviceRegisterRequestSchema;

export type PushDeviceRegisterParams = typeof pushDeviceRegisterParamsSchema.Type;

/** The phone named by its token and gateway, as its unregister and its standing's read name it. */
export const pushDeviceKeyParamsSchema = pushDeviceUnregisterRequestSchema;

export type PushDeviceKeyParams = typeof pushDeviceKeyParamsSchema.Type;

/** The phone's "Notify me" set, by its token and gateway. */
export const pushDeviceNotifyParamsSchema = pushDeviceNotifyRequestSchema;

export type PushDeviceNotifyParams = typeof pushDeviceNotifyParamsSchema.Type;

/** A register or an unregister as the app hears it: done, or why not. */
export const pushDeviceDoneAnswerViewSchema = answerView(pushDevicesContract.register);

export type PushDeviceDoneAnswerView = typeof pushDeviceDoneAnswerViewSchema.Type;

/** The phone's standing as its Settings reads it: its "Notify me" and how its pushes fared, or why not, a phone the service does not hold among it. */
export const pushDeviceStatusAnswerViewSchema = answerView(pushDevicesContract.status);

export type PushDeviceStatusAnswerView = typeof pushDeviceStatusAnswerViewSchema.Type;

/** A "Notify me" set as the app hears it: done, or why not, a phone the service does not hold among it. */
export const pushDeviceNotifyAnswerViewSchema = answerView(pushDevicesContract.notify);

export type PushDeviceNotifyAnswerView = typeof pushDeviceNotifyAnswerViewSchema.Type;

/** A token of the phone's Live Activity, its push-to-start token or its activity's update token, beside the phone's own token and gateway. */
export const liveActivityTokenParamsSchema = liveActivityTokenRequestSchema;

export type LiveActivityTokenParams = typeof liveActivityTokenParamsSchema.Type;

/** The phone's Live Activity ended or dismissed on the phone, by the phone's token and gateway. */
export const liveActivityEndedParamsSchema = liveActivityEndedRequestSchema;

export type LiveActivityEndedParams = typeof liveActivityEndedParamsSchema.Type;

/** A Live Activity token registered as the app hears it: done, or why not, a phone the service does not hold yet among it. */
export const liveActivityTokenAnswerViewSchema = answerView(liveActivitiesContract.startToken);

export type LiveActivityTokenAnswerView = typeof liveActivityTokenAnswerViewSchema.Type;

/** The phone's Live Activity's end as the app hears it: done, or why not. */
export const liveActivityEndedAnswerViewSchema = answerView(liveActivitiesContract.ended);

export type LiveActivityEndedAnswerView = typeof liveActivityEndedAnswerViewSchema.Type;

/** Whose inbox is followed: a plan's, or one agent's. */
export const INBOX_SCOPE_KIND = {
  TASK: "task",
} as const;

/** The kind of holder an inbox item is on: a task. */
export type InboxScopeKind = (typeof INBOX_SCOPE_KIND)[keyof typeof INBOX_SCOPE_KIND];

/** One task's inbox, as the window follows it: which kind, and the task's id. */
export const agentInboxScopeSchema = EffectSchema.Struct({
  kind: EffectSchema.Literals(Object.values(INBOX_SCOPE_KIND)),
  id: EffectSchema.NonEmptyString,
});

export type AgentInboxScope = typeof agentInboxScopeSchema.Type;

/** The task's inbox, as the window hears it: every item its agents posted and the cursor to read on from, or why there is none. */
const agentInboxAnswerViewSchema = EffectSchema.Union([inboxAnswerSchema, failed]);

export type AgentInboxAnswerView = typeof agentInboxAnswerViewSchema.Type;

/** A nod on one notice of the inbox, Got it, as the window asks it: the item, and the acknowledgment the service takes, its key the window's own. */
export const agentInboxAnswerParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxAcknowledgeRequestSchema.fields,
});

export type AgentInboxAnswerParams = typeof agentInboxAnswerParamsSchema.Type;

/** A nod or a close, as the window hears it: the item as it then stands and whether it was taken, or why there is no answer. */
export const agentInboxAnsweredViewSchema = factsUnheard(
  answerView(inboxContract.answer, { as: AGENT_INBOX_WRITE_RENAMES }),
);

export type AgentInboxAnsweredView = typeof agentInboxAnsweredViewSchema.Type;

/**
 * A close of one item without an answer, as the window asks it: the item,
 * and the close request the service takes, its key the window's own. It is
 * heard as an answer is (`agentInboxAnsweredViewSchema`). Note that a close
 * an older build queued on disk may name `held`, which the host held it
 * under then and now reads as nothing.
 */
export const agentInboxCloseParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxCloseRequestSchema.fields,
  held: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentInboxCloseParams = typeof agentInboxCloseParamsSchema.Type;

/** The member's own nod or close taken back, as the window asks it: the item, and the key that nod or close went under (`inboxTakeBackRequestSchema`). */
export const agentInboxTakeBackParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxTakeBackRequestSchema.fields,
});

export type AgentInboxTakeBackParams = typeof agentInboxTakeBackParamsSchema.Type;

/** A take-back, as the window hears it: the item as it then stands and what came of the take-back, or why there is no answer. */
export const agentInboxTakenBackViewSchema = factsUnheard(
  answerView(inboxContract.takeBack, { as: AGENT_INBOX_WRITE_RENAMES }),
);

export type AgentInboxTakenBackView = typeof agentInboxTakenBackViewSchema.Type;

/** A message on one item's thread, as the window asks it: the item, and the message request the service takes, its key the window's own. */
export const agentInboxMessageParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxMessageRequestSchema.fields,
});

export type AgentInboxMessageParams = typeof agentInboxMessageParamsSchema.Type;

/** A message on an item's thread, as the window hears it: the item as it then stands, its thread with the message on it, or why there is no answer. */
export const agentInboxMessagedViewSchema = factsUnheard(answerView(inboxContract.message));

export type AgentInboxMessagedView = typeof agentInboxMessagedViewSchema.Type;

/** A thread the window starts with one agent: the start request the service takes whole, its key the window's own. It is heard as a message on a thread is (`agentInboxMessagedViewSchema`). */
export const agentInboxStartParamsSchema = inboxStartRequestSchema;

export type AgentInboxStartParams = typeof agentInboxStartParamsSchema.Type;

/** One item by its id alone, as a link naming it so is opened. */
export const agentInboxItemHomeParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
});

/** Where one item stands, as the window hears it: its agent, its task, and its workspace, or why there is no answer, not found for one the account may not read. */
export const agentInboxItemHomeViewSchema = answerView(inboxContract.home);

export type AgentInboxItemHomeView = typeof agentInboxItemHomeViewSchema.Type;

/** One item marked read or unread for the account, as the window asks it: the item, and whether it is to read as unread. */
export const agentInboxReadStateParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  unread: EffectSchema.Boolean,
});

export type AgentInboxReadStateParams = typeof agentInboxReadStateParamsSchema.Type;

/** One item's reminder set for the account for an instant, in epoch milliseconds, on the message of its thread `messageId` names or on the item as a whole, or canceled where `until` is null; whether it is read stands as it was. */
export const agentInboxRemindParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  until: EffectSchema.NullOr(countedNumber),
  messageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  /** On a cancel, the instant the reminder seen came due at, which cancels that one alone, so a reminder set again since stands. */
  dueAt: EffectSchema.optionalKey(countedNumber),
});

export type AgentInboxRemindParams = typeof agentInboxRemindParamsSchema.Type;

/** One item marked read or unread, as the window hears it: the item's id and its read state for the account, or why there is no answer. */
export const agentInboxReadStateViewSchema = answerView(inboxContract.markItemRead, {
  as: AGENT_INBOX_WRITE_RENAMES,
});

export type AgentInboxReadStateView = typeof agentInboxReadStateViewSchema.Type;

/**
 * Every item of the Inbox marked read, as the window asks it: the workspace
 * the service marks, as its request names it, and the items the window
 * lists there, which the host draws read the moment it is asked.
 */
export const agentInboxReadAllParamsSchema = EffectSchema.Struct({
  ...inboxReadAllRequestSchema.fields,
  itemIds: EffectSchema.Array(EffectSchema.NonEmptyString),
});

export type AgentInboxReadAllParams = typeof agentInboxReadAllParamsSchema.Type;

/** Every item of the Inbox marked read, as the window hears it: how many were unread, or why there is no answer. */
export const agentInboxReadAllViewSchema = answerView(inboxContract.markAllRead, {
  as: AGENT_INBOX_WRITE_RENAMES,
});

export type AgentInboxReadAllView = typeof agentInboxReadAllViewSchema.Type;

/** A page of the account's settled items older than its feed holds, as an Inbox listing every item asks the host for it: the cursor the page reads past, the service's own word, where it is not the first. */
export const agentInboxOlderPageParamsSchema = EffectSchema.Struct({
  before: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentInboxOlderPageParams = typeof agentInboxOlderPageParamsSchema.Type;

/** A page of older items read into the host, as the window hears it: the cursor the next page reads past, none after the last, or that the service did not answer. The items reach the window on app state (`LIVE_READ.INBOX_OLDER`), never here. */
export const agentInboxOlderPageAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ next: EffectSchema.optionalKey(EffectSchema.NonEmptyString) }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(AGENT_CALL_FAILURE.UNANSWERED) }),
]);

export type AgentInboxOlderPageAnswer = typeof agentInboxOlderPageAnswerSchema.Type;

/** What waits across the account, as main hears it each time it moves: every open item, or why there is none. */
export const agentAccountInboxAnswerViewSchema = EffectSchema.Union([
  accountInboxAnswerSchema,
  failed,
]);

export type AgentAccountInboxAnswerView = typeof agentAccountInboxAnswerViewSchema.Type;

/** One image of an inbox item, as the window asks it: the item and the attachment its block names. */
export const agentInboxAttachmentParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  attachmentId: EffectSchema.NonEmptyString,
  /** The video the window plays: a recording is answered as its MP4 copy to one that plays MP4, as the iOS app's does, where one is kept; its WebM otherwise. */
  playable: EffectSchema.optionalKey(playableVideoTypeSchema),
});

export type AgentInboxAttachmentParams = typeof agentInboxAttachmentParamsSchema.Type;

/** One picture a tool answered an agent, or one of its workers where `callId` names the delegation call that started it. */
export const agentPictureParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  pictureId: EffectSchema.NonEmptyString,
  callId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  /** The video the window plays, as an inbox attachment's read takes it. */
  playable: EffectSchema.optionalKey(playableVideoTypeSchema),
});

/** One part of a message of an agent's transcript, or one of its workers' where `callId` names the delegation call that started it, by the message's id and the part's index among its parts: what the page carried cut (`cutParts`). */
export const agentPartParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  index: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  callId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentPartParams = typeof agentPartParamsSchema.Type;

/** The part whole, as the window hears it, or why there is none. */
export const agentPartViewSchema = answerView(messagesContract.agentPart);

export type AgentPartView = typeof agentPartViewSchema.Type;

/**
 * The type a served file stands under: a transcript's picture may be a WebM an agent recorded, its MP4 copy to a window that plays MP4, or a sound clip, as well as a picture or a file.
 * Note that a type this build does not know reads as a file of any other kind, whose chip saves its bytes, so a type a later build serves is never a failed read.
 */
const servedFileTypeSchema = literalsReadingUnknown(
  [
    ...Object.values(AGENT_ATTACHMENT_TYPE),
    CONVERSATION_MEDIA_TYPE.WEBM,
    MP4_TYPE,
    ...Object.values(AUDIO_TYPE),
  ],
  AGENT_ATTACHMENT_TYPE.OTHER,
);

/**
 * The image, or the file an inbox answer carried, as the window hears it:
 * its bytes in base64 under the media type the service sniffed and kept, or
 * the type the file traveled as, which the window draws or opens from a
 * `data:` URL of its own making, or why there is none. The host fetched it under
 * the account, so the window holds no bearer and no address.
 */
export const agentInboxAttachmentViewSchema = EffectSchema.Union([
  EffectSchema.Struct({ contentType: servedFileTypeSchema, base64: EffectSchema.String }),
  failed,
]);

export type AgentInboxAttachmentView = typeof agentInboxAttachmentViewSchema.Type;

/** One image an agent's pull request's overview names, as the window asks for it: the agent, and the address GitHub's rendering spelled. */
export const agentGitHubImageParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  src: EffectSchema.NonEmptyString.check(
    EffectSchema.isMaxLength(GITHUB_IMAGE_BOUNDS.MAX_URL_CHARS),
  ),
});

/** The media types an image read from GitHub may be. */
export const githubImageTypeSchema = EffectSchema.Literals(Object.values(GITHUB_IMAGE_TYPE));

/**
 * That image, as the window hears it: its bytes in base64 under the type
 * GitHub served, which the window draws from a `data:` URL of its own
 * making, or why there is none. The service read it on the App's token, so
 * the window holds no signed address and asks GitHub nothing itself.
 */
export const agentGitHubImageViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    contentType: githubImageTypeSchema,
    base64: EffectSchema.String,
  }),
  failed,
]);

export type AgentGitHubImageView = typeof agentGitHubImageViewSchema.Type;
