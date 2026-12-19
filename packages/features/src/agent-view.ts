import { CommandPrefixSchema, literalsReadingUnknown, optionalReadingUnknown } from "@repo/wire";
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
import { billingRequiredDataSchema } from "./billing-refusal-wire.js";
import type { ComposerDraftClear } from "./composer-draft-clear.js";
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
import { sentContract } from "./contract/sent.js";
import { slackConfigTokenContract } from "./contract/slack-config-token.js";
import { slackManagerAppContract } from "./contract/slack-manager-app.js";
import { slackMemberTokenContract } from "./contract/slack-member-token.js";
import { voiceContract } from "./contract/voice.js";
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
  inboxHandOffRequestSchema,
  inboxItemSchema,
  inboxMessageRequestSchema,
  inboxMessageSchema,
  inboxRankNowRequestSchema,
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
  managerChatPinRequestSchema,
  managerChatReactRequestSchema,
  managerChatThreadDeleteRequestSchema,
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
import { repositoryUnreachedSchema } from "./repository-reach-wire.js";
import { sentRequestSchema } from "./sent-wire.js";
import { countedNumber, HOSTED_API_ERROR, wireUuidSchema } from "./service-wire.js";
import {
  slackConfigTokenRequestSchema,
  slackConfigTokenSaveRequestSchema,
} from "./slack-config-token-wire.js";
import {
  slackManagerAppCreateRequestSchema,
  slackManagerAppListRequestSchema,
  slackManagerAppRenameRequestSchema,
} from "./slack-manager-app-wire.js";
import { slackMemberTokenRequestSchema } from "./slack-member-token-wire.js";
import {
  soundAddRequestSchema,
  soundChoiceRequestSchema,
  soundIdSchema,
  soundRenameRequestSchema,
} from "./sound-clip-wire.js";
import { playableVideoTypeSchema } from "./video-signature.js";
import { viewChoiceWriteSchema } from "./view-choice-wire.js";
import { voiceSessionRequestSchema } from "./voice-wire.js";

export const AGENT_RENAMES = {
  [HOSTED_API_ERROR.INVALID_REQUEST]: "invalid-choice",
} as const;

const AGENT_ACCOUNT_CALLS = {
  models: modelsContract,
  dictation: dictationContract,
  voice: voiceContract,
  pushDevices: pushDevicesContract,
  liveActivities: liveActivitiesContract,
  githubToken: githubTokenContract,
  slackConfigToken: slackConfigTokenContract,
  slackManagerApp: slackManagerAppContract,
  slackMemberToken: slackMemberTokenContract,
  sent: sentContract,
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

const AGENT_HOST_CALLS = {
  hosts: {
    list: hostsContract.list,
    presence: hostsContract.presence,
    remove: hostsContract.remove,
  },
};

const READ_AS_UNANSWERED = HOSTED_CALL_FAILURE.UNANSWERED;

export const AGENT_DELETE_RENAMES = {
  [HOSTED_API_ERROR.NOT_PERMITTED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.NATIVE_AGENT_NOT_HERE]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_RETIRED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.DEVICE_REMOVED]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: READ_AS_UNANSWERED,
} as const;

export const AGENT_ARCHIVE_RENAMES = {
  ...AGENT_DELETE_RENAMES,
  [HOSTED_API_ERROR.ALREADY_WRITTEN]: READ_AS_UNANSWERED,
} as const;

export const AGENT_CHOOSE_RENAMES = {
  ...AGENT_ARCHIVE_RENAMES,
  ...AGENT_RENAMES,
  [HOSTED_API_ERROR.AGENT_NOT_READY]: READ_AS_UNANSWERED,
} as const;

export const AGENT_START_RENAMES = {
  ...AGENT_RENAMES,
  [HOSTED_API_ERROR.BRANCH_NOT_FOUND]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_RETIRED]: READ_AS_UNANSWERED,
} as const;

const AGENT_ROW_RENAMES = {
  ...AGENT_RENAMES,
  [HOSTED_API_ERROR.ALREADY_WRITTEN]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.BRANCH_NOT_FOUND]: READ_AS_UNANSWERED,
  [HOSTED_API_ERROR.AGENT_RETIRED]: READ_AS_UNANSWERED,
} as const;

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

const {
  [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE]: _reachOffered,
  ...PULL_REQUEST_WRITE_VIEW_RENAMES
} = AGENT_NOT_FOUND_RENAMES;

const {
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: _rewindMacAway,
  [HOSTED_API_ERROR.DEVICE_REMOVED]: _rewindMacRemoved,
  ...REWIND_RENAMES
} = AGENT_NOT_FOUND_RENAMES;

export const AGENT_REWIND_RENAMES = REWIND_RENAMES;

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

export const AGENT_INBOX_WRITE_RENAMES = {
  [HOSTED_API_ERROR.ALREADY_WRITTEN]: READ_AS_UNANSWERED,
} as const;

const AGENT_MESSAGE_CALLS = {
  messages: {
    agent: messagesContract.agent,
    agentWorker: messagesContract.agentWorker,
    send: messagesContract.send,
    chatSend: messagesContract.chatSend,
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
    doneThread: agentsContract.doneThread,
  },
};

export const AGENT_CALL_FAILURE = {
  ...failureSetOf(AGENT_ACCOUNT_CALLS, { as: AGENT_RENAMES }),
  ...failureSetOf(AGENT_HOST_CALLS),
  ...failureSetOf(AGENT_ROW_CALLS, { as: AGENT_ROW_RENAMES }),
  ...failureSetOf(AGENT_MESSAGE_CALLS, { as: AGENT_INBOX_WRITE_RENAMES }),
  ...failureSetOf(AGENT_PAGE_CALLS, { as: AGENT_NOT_FOUND_RENAMES }),
} as const;

export type AgentCallFailure = (typeof AGENT_CALL_FAILURE)[keyof typeof AGENT_CALL_FAILURE];

const failureSchema = EffectSchema.Literals(Object.values(AGENT_CALL_FAILURE));

const failed = EffectSchema.Struct({
  failure: failureSchema,
  cause: EffectSchema.optionalKey(failureFactsSchema),
});

const failedReaching = EffectSchema.Struct({
  ...failed.fields,
  unreached: EffectSchema.optionalKey(repositoryUnreachedSchema),
  resetsAt: EffectSchema.optionalKey(EffectSchema.Number),
  provider: EffectSchema.optionalKey(modelProviderSchema),
  localAgentRefusal: optionalReadingUnknown(localAgentRefusalSchema),
  refusedDevice: EffectSchema.optionalKey(refusedDeviceSchema),
  ...billingRequiredDataSchema.fields,
});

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

const agentModelsAnswerSchema = answerView(modelsContract.list);

export type AgentModelsAnswer = typeof agentModelsAnswerSchema.Type;

export const agentDefaultAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    choice: modelChoiceSchema,
    txid: EffectSchema.optionalKey(EffectSchema.String),
  }),
  answerView(accountContract.writePreferences, { as: AGENT_RENAMES }).members[1],
]);

export type AgentDefaultAnswer = typeof agentDefaultAnswerViewSchema.Type;

export const chaptersProviderAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    provider: modelProviderSchema,
    txid: EffectSchema.optionalKey(EffectSchema.String),
  }),
  failed,
]);

export type ChaptersProviderAnswer = typeof chaptersProviderAnswerViewSchema.Type;

const hostsAnswerViewSchema = answerView(hostsContract.list);

export type HostsAnswerView = typeof hostsAnswerViewSchema.Type;

const devicePresenceAnswerViewSchema = answerView(hostsContract.presence);

export type DevicePresenceAnswerView = typeof devicePresenceAnswerViewSchema.Type;

export const machineAllowedAppsAnswerViewSchema = answerView(hostsContract.allowedApps);

export type MachineAllowedAppsAnswerView = typeof machineAllowedAppsAnswerViewSchema.Type;

export const macAppIconAnswerViewSchema = answerView(hostsContract.appIcon);

export type MacAppIconAnswerView = typeof macAppIconAnswerViewSchema.Type;

export const hostDoneAnswerViewSchema = answerView(hostsContract.remove);

export type HostDoneAnswerView = typeof hostDoneAnswerViewSchema.Type;

export const hostIdParamsSchema = hostIdRequestSchema;

export const machineAskAnsweredViewSchema = answerView(hostsContract.answerMachineAsk);

export type MachineAskAnsweredView = typeof machineAskAnsweredViewSchema.Type;

export const machineAskAnswerParamsSchema = machineAskAnswerRequestSchema;

export const machineChangeParamsSchema = machineChangeRequestSchema;

export type MachineChangeParams = typeof machineChangeParamsSchema.Type;

export const thisMacHostSetAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    done: EffectSchema.Literal(true),
    stillListed: EffectSchema.optionalKey(EffectSchema.Literal(true)),
    folderLeft: EffectSchema.optionalKey(EffectSchema.String),
  }),
  EffectSchema.Struct({
    ...hostDoneAnswerViewSchema.members[1].fields,
    anotherAccount: EffectSchema.optionalKey(EffectSchema.Literal(true)),
    outsideApplications: EffectSchema.optionalKey(
      EffectSchema.Struct({ appName: EffectSchema.String }),
    ),
  }),
]);

export type ThisMacHostSetAnswerView = typeof thisMacHostSetAnswerViewSchema.Type;

export const thisMacHostSetParamsSchema = EffectSchema.Struct({
  on: EffectSchema.Boolean,
  deleteFolders: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export const VM_FOLDER_REFUSAL = {
  MISSING: "missing",
  VOLUME: "volume",
  UNREADABLE: "unreadable",
} as const;

const vmFolderRefusedSchema = EffectSchema.Struct({
  reason: EffectSchema.String,
  volume: EffectSchema.optionalKey(EffectSchema.String),
});

export type VmFolderRefused = typeof vmFolderRefusedSchema.Type;

export const thisMacVmFolderChooseAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    folder: EffectSchema.String,
    refused: EffectSchema.optionalKey(vmFolderRefusedSchema),
  }),
  EffectSchema.Struct({ canceled: EffectSchema.Literal(true) }),
  hostDoneAnswerViewSchema.members[1],
]);

export type ThisMacVmFolderChooseAnswerView = typeof thisMacVmFolderChooseAnswerViewSchema.Type;

export const thisMacVmFolderSetParamsSchema = EffectSchema.Struct({
  folder: EffectSchema.NullOr(EffectSchema.String),
  deleteOld: EffectSchema.Boolean,
});

export const thisMacVmFolderSetAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    done: EffectSchema.Literal(true),
    oldLeft: EffectSchema.optionalKey(EffectSchema.String),
  }),
  EffectSchema.Struct({
    ...hostDoneAnswerViewSchema.members[1].fields,
    refused: EffectSchema.optionalKey(vmFolderRefusedSchema),
  }),
]);

export type ThisMacVmFolderSetAnswerView = typeof thisMacVmFolderSetAnswerViewSchema.Type;

export const providerKeysAnswerViewSchema = answerView(accountContract.providerKeys);

export type ProviderKeysAnswerView = typeof providerKeysAnswerViewSchema.Type;

export const chatGptDeviceStartAnswerViewSchema = answerView(
  accountContract.startChatGptDeviceLogin,
);

export type ChatGptDeviceStartAnswerView = typeof chatGptDeviceStartAnswerViewSchema.Type;

export const chatGptDeviceLoginParamsSchema = chatGptDeviceLoginRequestSchema;

export type ChatGptDeviceLoginParams = typeof chatGptDeviceLoginParamsSchema.Type;

const CHATGPT_DEVICE_INTERVAL_MAX_SECONDS = 60;

export const chatGptDeviceWaitParamsSchema = EffectSchema.Struct({
  ...chatGptDeviceLoginRequestSchema.fields,
  intervalSeconds: EffectSchema.Int.check(
    EffectSchema.isGreaterThan(0),
    EffectSchema.isLessThanOrEqualTo(CHATGPT_DEVICE_INTERVAL_MAX_SECONDS),
  ),
});

export const chatGptDevicePollAnswerViewSchema = answerView(accountContract.pollChatGptDeviceLogin);

export type ChatGptDevicePollAnswerView = typeof chatGptDevicePollAnswerViewSchema.Type;

export const geminiPlanStartAnswerViewSchema = answerView(accountContract.startGeminiPlanLogin);

export type GeminiPlanStartAnswerView = typeof geminiPlanStartAnswerViewSchema.Type;

export const geminiPlanStartParamsSchema = EffectSchema.UndefinedOr(
  geminiPlanLoginStartRequestSchema,
);

export type GeminiPlanStartParams = typeof geminiPlanStartParamsSchema.Type;

export const geminiPlanLoginParamsSchema = geminiPlanLoginRequestSchema;

export type GeminiPlanLoginParams = typeof geminiPlanLoginParamsSchema.Type;

export const geminiPlanCodeParamsSchema = geminiPlanLoginCodeRequestSchema;

export type GeminiPlanCodeParams = typeof geminiPlanCodeParamsSchema.Type;

export const geminiPlanWaitParamsSchema = EffectSchema.Struct({
  ...geminiPlanLoginRequestSchema.fields,
  intervalSeconds: EffectSchema.Int.check(
    EffectSchema.isGreaterThan(0),
    EffectSchema.isLessThanOrEqualTo(CHATGPT_DEVICE_INTERVAL_MAX_SECONDS),
  ),
  since: EffectSchema.Literals([
    GEMINI_PLAN_LOGIN.STARTING,
    GEMINI_PLAN_LOGIN.AWAITING_CODE,
    GEMINI_PLAN_LOGIN.SIGNING_IN,
  ]),
});

export const geminiPlanPollAnswerViewSchema = answerView(accountContract.pollGeminiPlanLogin);

export type GeminiPlanPollAnswerView = typeof geminiPlanPollAnswerViewSchema.Type;

export const providerKeySaveParamsSchema = providerKeySaveRequestSchema;

export type ProviderKeySaveParams = typeof providerKeySaveParamsSchema.Type;

export const providerKeyRemoveParamsSchema = EffectSchema.Struct({
  provider: EffectSchema.Literals(Object.values(PROVIDER_KEY_PROVIDER)),
  kind: EffectSchema.optionalKey(providerKeyKindSchema),
  subscriptionId: EffectSchema.optionalKey(subscriptionIdSchema),
});

export type ProviderKeyRemoveParams = typeof providerKeyRemoveParamsSchema.Type;

export const providerKeyForAgentsParamsSchema = providerKeyForAgentsRequestSchema;

export type ProviderKeyForAgentsParams = typeof providerKeyForAgentsParamsSchema.Type;

export const providerKeyResetCreditParamsSchema = providerKeyResetCreditRequestSchema;

export type ProviderKeyResetCreditParams = typeof providerKeyResetCreditParamsSchema.Type;

export const planUsageRefreshParamsSchema = planUsageRefreshRequestSchema;

export type PlanUsageRefreshParams = typeof planUsageRefreshParamsSchema.Type;

export const subscriptionLabelParamsSchema = subscriptionLabelRequestSchema;

export type SubscriptionLabelParams = typeof subscriptionLabelParamsSchema.Type;

export const subscriptionOrderParamsSchema = subscriptionOrderRequestSchema;

export type SubscriptionOrderParams = typeof subscriptionOrderParamsSchema.Type;

export const chatGptDeviceStartParamsSchema = EffectSchema.UndefinedOr(
  chatGptDeviceStartRequestSchema,
);

export type ChatGptDeviceStartParams = typeof chatGptDeviceStartParamsSchema.Type;

export const githubTokenAnswerViewSchema = answerView(githubTokenContract.read);

export type GitHubTokenAnswerView = typeof githubTokenAnswerViewSchema.Type;

export const githubTokenSaveParamsSchema = githubTokenSaveRequestSchema;

export type GitHubTokenSaveParams = typeof githubTokenSaveParamsSchema.Type;

export const slackConfigTokenAnswerViewSchema = answerView(slackConfigTokenContract.read);

export type SlackConfigTokenAnswerView = typeof slackConfigTokenAnswerViewSchema.Type;

export const slackConfigTokenParamsSchema = slackConfigTokenRequestSchema;

export type SlackConfigTokenParams = typeof slackConfigTokenParamsSchema.Type;

export const slackConfigTokenSaveParamsSchema = slackConfigTokenSaveRequestSchema;

export type SlackConfigTokenSaveParams = typeof slackConfigTokenSaveParamsSchema.Type;

export const slackMemberTokenAnswerViewSchema = answerView(slackMemberTokenContract.read);

export type SlackMemberTokenAnswerView = typeof slackMemberTokenAnswerViewSchema.Type;

export const slackMemberTokenConnectAnswerViewSchema = answerView(slackMemberTokenContract.connect);

export type SlackMemberTokenConnectAnswerView = typeof slackMemberTokenConnectAnswerViewSchema.Type;

export const slackMemberTokenParamsSchema = slackMemberTokenRequestSchema;

export type SlackMemberTokenParams = typeof slackMemberTokenParamsSchema.Type;

export const sentListAnswerViewSchema = answerView(sentContract.list);

export type SentListAnswerView = typeof sentListAnswerViewSchema.Type;

export const sentListParamsSchema = sentRequestSchema;

export type SentListParams = typeof sentListParamsSchema.Type;

export const slackManagerAppListAnswerViewSchema = answerView(slackManagerAppContract.list);

export type SlackManagerAppListAnswerView = typeof slackManagerAppListAnswerViewSchema.Type;

export const slackManagerAppListParamsSchema = slackManagerAppListRequestSchema;

export type SlackManagerAppListParams = typeof slackManagerAppListParamsSchema.Type;

export const slackManagerAppCreateAnswerViewSchema = answerView(slackManagerAppContract.create);

export type SlackManagerAppCreateAnswerView = typeof slackManagerAppCreateAnswerViewSchema.Type;

export const slackManagerAppInstallUrlAnswerViewSchema = answerView(
  slackManagerAppContract.installUrl,
);

export type SlackManagerAppInstallUrlAnswerView =
  typeof slackManagerAppInstallUrlAnswerViewSchema.Type;

export const slackManagerAppCreateParamsSchema = slackManagerAppCreateRequestSchema;

export type SlackManagerAppCreateParams = typeof slackManagerAppCreateParamsSchema.Type;

export const slackManagerAppRenameAnswerViewSchema = answerView(slackManagerAppContract.rename);

export type SlackManagerAppRenameAnswerView = typeof slackManagerAppRenameAnswerViewSchema.Type;

export const slackManagerAppRenameParamsSchema = slackManagerAppRenameRequestSchema;

export type SlackManagerAppRenameParams = typeof slackManagerAppRenameParamsSchema.Type;

export const soundIdParamsSchema = EffectSchema.Struct({ id: soundIdSchema });

export type SoundIdParams = typeof soundIdParamsSchema.Type;

export const soundClipAnswerViewSchema = answerView(accountContract.sound);

export type SoundClipAnswerView = typeof soundClipAnswerViewSchema.Type;

export const soundAddParamsSchema = soundAddRequestSchema;

export type SoundAddParams = typeof soundAddParamsSchema.Type;

export const soundAddAnswerViewSchema = answerView(accountContract.addSound);

export type SoundAddAnswerView = typeof soundAddAnswerViewSchema.Type;

export const soundRenameParamsSchema = soundRenameRequestSchema;

export type SoundRenameParams = typeof soundRenameParamsSchema.Type;

export const soundStateViewSchema = answerView(accountContract.renameSound);

export type SoundStateView = typeof soundStateViewSchema.Type;

export const soundChoiceParamsSchema = soundChoiceRequestSchema;

export type SoundChoiceParams = typeof soundChoiceParamsSchema.Type;

export const soundChoiceAnswerViewSchema = answerView(accountContract.chooseSound);

export type SoundChoiceAnswerView = typeof soundChoiceAnswerViewSchema.Type;

export const viewChoiceWriteParamsSchema = viewChoiceWriteSchema;

export type ViewChoiceWriteParams = typeof viewChoiceWriteParamsSchema.Type;

export const viewChoiceWrittenViewSchema = answerView(accountContract.writeViewChoice);

export type ViewChoiceWrittenView = typeof viewChoiceWrittenViewSchema.Type;

export const memoriesAnswerViewSchema = answerView(accountContract.forgetMemory);

export type MemoriesAnswerView = typeof memoriesAnswerViewSchema.Type;

export const memoriesFollowParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  [MEMORY_QUERY.MANAGER_ID]: memoryManagerIdSchema,
});

export type MemoriesFollowParams = typeof memoriesFollowParamsSchema.Type;

export const memoryForgetParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  id: memoryIdSchema,
  [MEMORY_QUERY.MANAGER_ID]: memoryManagerIdSchema,
});

export type MemoryForgetParams = typeof memoryForgetParamsSchema.Type;

export const memorySaveParamsSchema = memorySaveRequestSchema;

export type MemorySaveParams = typeof memorySaveParamsSchema.Type;

export const MEMORY_SAVE_FAILURE = failureSetOf({ saveMemory: accountContract.saveMemory });

export const memorySaveAnswerViewSchema = answerView(accountContract.saveMemory);

export type MemorySaveAnswerView = typeof memorySaveAnswerViewSchema.Type;

const allowedCommandsAnswerViewSchema = answerView(accountContract.allowedCommands);

export type AllowedCommandsAnswerView = typeof allowedCommandsAnswerViewSchema.Type;

export const allowedCommandWriteParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({ add: CommandPrefixSchema }),
  EffectSchema.Struct({ edit: CommandPrefixSchema, to: CommandPrefixSchema }),
  EffectSchema.Struct({ remove: CommandPrefixSchema }),
]);

export type AllowedCommandWriteParams = typeof allowedCommandWriteParamsSchema.Type;

export const ALLOWED_COMMANDS_WRITE_FAILURE = failureSetOf({
  addAllowedCommand: accountContract.addAllowedCommand,
});

export const allowedCommandsWriteAnswerViewSchema = answerView(accountContract.addAllowedCommand);

export type AllowedCommandsWriteAnswerView = typeof allowedCommandsWriteAnswerViewSchema.Type;

export const agentDefaultWriteParamsSchema = modelChoiceSchema;

export const chaptersProviderWriteParamsSchema = EffectSchema.Struct({
  provider: modelApiProviderSchema,
});

export type ChaptersProviderWriteParams = typeof chaptersProviderWriteParamsSchema.Type;

export const agentListParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  includeArchived: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export const agentWorkspaceListParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  repository: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  words: EffectSchema.optionalKey(
    EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_SEARCH_CHARS)),
  ),
  includeArchived: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentWorkspaceListParams = typeof agentWorkspaceListParamsSchema.Type;

export const agentListAnswerViewSchema = answerView(agentsContract.listOfTask);

export type AgentListAnswer = typeof agentListAnswerViewSchema.Type;

export const agentStartParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  ...agentStartRequestFields,
}).check(EffectSchema.makeFilter(({ taskId, from }) => taskId !== undefined || from !== undefined));

export type AgentStartParams = typeof agentStartParamsSchema.Type;

export const agentAgentAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    agent: agentSummarySchema,
    txid: agentAnswerSchema.fields.txid,
    queued: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  }),
  EffectSchema.Struct({
    ...failedReaching.fields,
    rewound: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  }),
]);

export type AgentAgentAnswer = typeof agentAgentAnswerSchema.Type;

export type AgentMessageRefusal = Extract<AgentAgentAnswer, { readonly failure: unknown }>;

export interface SendingMessage {
  readonly id: string;
  readonly clientKey: string;
  readonly text: string;
  readonly files?: QueuedMessage["files"];
  readonly sentAt: number;
  readonly steers: boolean;
  readonly rewinds?: string;
  readonly restoresFiles?: boolean;
  readonly taskId?: string;
  readonly sentBy?: string;
  readonly comment?: MessageComment;
  readonly clearsDraft?: ComposerDraftClear;
  readonly refused?: AgentMessageRefusal;
}

const agentMessageAnswerViewSchema = answerView(messagesContract.send);

export type AgentMessageAnswerView = typeof agentMessageAnswerViewSchema.Type;

export const attachmentUploadAnswerViewSchema = answerView(messagesContract.attachmentUpload);

export type AttachmentUploadAnswerView = typeof attachmentUploadAnswerViewSchema.Type;

export const agentChatSendAnswerViewSchema = answerView(messagesContract.chatSend);

export type AgentChatSendAnswerView = typeof agentChatSendAnswerViewSchema.Type;

export const agentChatSendParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentChatSendRequestSchema.fields,
});

export type AgentChatSendParams = typeof agentChatSendParamsSchema.Type;

export type ManagerChatRefusal = Extract<AgentChatSendAnswerView, { readonly failure: unknown }>;

export interface ManagerChatSending {
  readonly clientKey: string;
  readonly text: string;
  readonly attachments?: AgentChatSendParams["attachments"];
  readonly sentAt: number;
  readonly threadRoot?: string;
  readonly sentBy?: string;
  readonly clearsDraft?: ComposerDraftClear;
  readonly refused?: ManagerChatRefusal;
}

export const managerChatUnsendParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  clientKey: EffectSchema.NonEmptyString,
});

export type ManagerChatUnsendParams = typeof managerChatUnsendParamsSchema.Type;

export const agentInboxUnsendParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  clientKey: EffectSchema.NonEmptyString,
});

export type AgentInboxUnsendParams = typeof agentInboxUnsendParamsSchema.Type;

export const managerChatReactParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  ...managerChatReactRequestSchema.fields,
  emoji: EffectSchema.optionalKey(EffectSchema.String),
});

export type ManagerChatReactParams = typeof managerChatReactParamsSchema.Type;

export const managerChatReactAnswerViewSchema = answerView(messagesContract.chatReact);

export type ManagerChatReactAnswerView = typeof managerChatReactAnswerViewSchema.Type;

export const managerChatPinParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  ...managerChatPinRequestSchema.fields,
  pinnedByName: EffectSchema.optionalKey(EffectSchema.String),
  pinnedById: EffectSchema.optionalKey(EffectSchema.String),
});

export type ManagerChatPinParams = typeof managerChatPinParamsSchema.Type;

export const managerChatPinAnswerViewSchema = answerView(messagesContract.chatPin);

export const managerChatVersionsParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
});

export const managerChatVersionsAnswerViewSchema = answerView(messagesContract.chatVersions);

export const messagePreviewParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  holderAgentId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  holderMessageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export const messagePreviewAnswerViewSchema = answerView(messagesContract.preview);

export type MessagePreviewAnswerView = typeof messagePreviewAnswerViewSchema.Type;

export type ManagerChatVersionsAnswerView = typeof managerChatVersionsAnswerViewSchema.Type;

export type ManagerChatPinAnswerView = typeof managerChatPinAnswerViewSchema.Type;

export const managerChatEditParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  ...managerChatEditRequestSchema.fields,
});

export type ManagerChatEditParams = typeof managerChatEditParamsSchema.Type;

export const managerChatEditAnswerViewSchema = answerView(messagesContract.chatEdit);

export type ManagerChatEditAnswerView = typeof managerChatEditAnswerViewSchema.Type;

export const managerChatThreadDeleteParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  ...managerChatThreadDeleteRequestSchema.fields,
});

export type ManagerChatThreadDeleteParams = typeof managerChatThreadDeleteParamsSchema.Type;

export const managerChatThreadDeleteAnswerViewSchema = answerView(
  messagesContract.chatThreadDelete,
);

export type ManagerChatThreadDeleteAnswerView = typeof managerChatThreadDeleteAnswerViewSchema.Type;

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

export const agentQueueAnswerViewSchema = answerView(messagesContract.queue);

export type AgentQueueAnswerView = typeof agentQueueAnswerViewSchema.Type;

export const agentDeleteAnswerViewSchema = answerView(agentsContract.delete, {
  as: AGENT_DELETE_RENAMES,
});

export type AgentDeleteAnswerView = typeof agentDeleteAnswerViewSchema.Type;

export const agentApprovalAnswerViewSchema = answerView(agentsContract.answerApproval);

export type AgentApprovalAnswerView = typeof agentApprovalAnswerViewSchema.Type;

export const agentWarmAnswerViewSchema = answerView(agentsContract.warm);

export type AgentWarmAnswerView = typeof agentWarmAnswerViewSchema.Type;

export const agentRunActionParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  actionId: EffectSchema.NonEmptyString,
});

export const agentRunActionAnswerViewSchema = answerView(agentsContract.runAction);

export type AgentRunActionAnswerView = typeof agentRunActionAnswerViewSchema.Type;

export const agentRunActionStopAnswerViewSchema = answerView(agentsContract.stopRunAction);

export type AgentRunActionStopAnswerView = typeof agentRunActionStopAnswerViewSchema.Type;

export const agentMessagesParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  after: EffectSchema.NonEmptyString,
  callId: EffectSchema.optionalKey(agentCallIdSchema),
});

export type AgentMessagesParams = typeof agentMessagesParamsSchema.Type;

export const agentMessagesAnswerViewSchema = EffectSchema.Union([
  agentMessagesAnswerSchema,
  failed,
]);

export type AgentMessagesAnswerView = typeof agentMessagesAnswerViewSchema.Type;

export const TRANSCRIPT_KIND = {
  AGENT: "agent",
} as const;

export const agentTranscriptKeySchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(TRANSCRIPT_KIND.AGENT),
  agentId: EffectSchema.NonEmptyString,
  callId: EffectSchema.optionalKey(agentCallIdSchema),
});

export type AgentTranscriptKey = typeof agentTranscriptKeySchema.Type;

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

export const agentTranscriptOlderParamsSchema = EffectSchema.Struct({
  ...agentTranscriptKeySchema.fields,
  before: agentBeforeSchema,
});

export type AgentTranscriptOlderParams = typeof agentTranscriptOlderParamsSchema.Type;

export const agentTranscriptOlderAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ landed: EffectSchema.Boolean }),
  failed,
]);

export type AgentTranscriptOlderAnswer = typeof agentTranscriptOlderAnswerSchema.Type;

export const managerChatOlderParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  before: countedNumber,
});

export const managerChatThreadOlderParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  root: EffectSchema.NonEmptyString,
  before: countedNumber,
});

export const managerThreadsOlderParamsSchema = EffectSchema.Struct({
  before: countedNumber,
});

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

export const agentChooseParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...modelChoiceSchema.fields,
});

export type AgentChooseParams = typeof agentChooseParamsSchema.Type;

export const agentRenameParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentRenameRequestSchema.fields,
});

export type AgentRenameParams = typeof agentRenameParamsSchema.Type;

export const agentServersParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentServersRequestSchema.fields,
});

export type AgentServersParams = typeof agentServersParamsSchema.Type;

export const agentPermissionModeParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentPermissionModeRequestSchema.fields,
});

export type AgentPermissionModeParams = typeof agentPermissionModeParamsSchema.Type;

export const agentFaceParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentFaceRequestSchema.fields,
});

export type AgentFaceParams = typeof agentFaceParamsSchema.Type;

export const agentInstructionsParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentInstructionsRequestSchema.fields,
});

export type AgentInstructionsParams = typeof agentInstructionsParamsSchema.Type;

export const agentApprovalAnswerParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  approvalId: EffectSchema.NonEmptyString,
  ...approvalAnswerRequestSchema.fields,
});

export const agentArchiveParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentArchiveRequestSchema.fields,
});

export type AgentArchiveParams = typeof agentArchiveParamsSchema.Type;

export const agentPinParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...agentPinRequestSchema.fields,
});

export type AgentPinParams = typeof agentPinParamsSchema.Type;

const agentUnreadFromSchema = EffectSchema.Struct({
  messageId: EffectSchema.NonEmptyString,
  sentAt: countedNumber,
});

export const agentMarkReadParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  readMark: readMarkSchema,
  unreadFrom: EffectSchema.optionalKey(agentUnreadFromSchema),
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentMarkReadParams = typeof agentMarkReadParamsSchema.Type;

export const agentRemindThreadParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  thread: EffectSchema.NonEmptyString,
  until: EffectSchema.NullOr(countedNumber),
  messageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentRemindThreadParams = typeof agentRemindThreadParamsSchema.Type;

export const agentRemindThreadViewSchema = answerView(agentsContract.remindThread, {
  as: AGENT_INBOX_WRITE_RENAMES,
});

export type AgentRemindThreadView = typeof agentRemindThreadViewSchema.Type;

export const agentDoneThreadParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  thread: EffectSchema.NonEmptyString,
  done: EffectSchema.Boolean,
});

export type AgentDoneThreadParams = typeof agentDoneThreadParamsSchema.Type;

export const agentDoneThreadViewSchema = answerView(agentsContract.doneThread, {
  as: AGENT_INBOX_WRITE_RENAMES,
});

export type AgentDoneThreadView = typeof agentDoneThreadViewSchema.Type;

export const agentStopParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const agentWarmParamsSchema = EffectSchema.Struct({
  ...agentStopParamsSchema.fields,
  chat: EffectSchema.optionalKey(agentChatHoldSchema.fields.chat),
  holder: EffectSchema.optionalKey(agentChatHoldSchema.fields.holder),
});

export const agentRewindParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  restoreFiles: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentRewindParams = typeof agentRewindParamsSchema.Type;

export const agentUnsendParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  lineId: EffectSchema.NonEmptyString,
});

export type AgentUnsendParams = typeof agentUnsendParamsSchema.Type;

export const agentPageParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const managerChatThreadParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  root: EffectSchema.NonEmptyString,
});

export const agentPageAnswerViewSchema = answerView(agentsContract.read);

export type AgentPageAnswerView = typeof agentPageAnswerViewSchema.Type;

export const agentPullRequestParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const agentTurnChangesParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
});

export const PULL_REQUEST_PART = {
  PULL_REQUEST: "pullRequest",
  CHECKS: "checks",
  CONVERSATION: "conversation",
  PUBLISHED: "published",
  REVIEW_OPTIONS: "reviewOptions",
  VIEWED: "viewed",
  CHANGES: "changes",
} as const;

export type PullRequestPart = (typeof PULL_REQUEST_PART)[keyof typeof PULL_REQUEST_PART];

const agentPullRequestAnswerViewSchema = answerView(agentPullRequestsContract.pullRequest, {
  as: AGENT_NOT_FOUND_RENAMES,
});

export type AgentPullRequestAnswerView = typeof agentPullRequestAnswerViewSchema.Type;

export const agentTurnChangesAnswerViewSchema = answerView(agentsContract.turnChanges);

export type AgentTurnChangesAnswerView = typeof agentTurnChangesAnswerViewSchema.Type;

const agentWorkspaceToolsAnswerViewSchema = answerView(agentsContract.workspaceTools);

export type AgentWorkspaceToolsAnswerView = typeof agentWorkspaceToolsAnswerViewSchema.Type;

export const agentDefaultMachineAnswerViewSchema = answerView(agentsContract.setDefaultMachine);

export type AgentDefaultMachineAnswerView = typeof agentDefaultMachineAnswerViewSchema.Type;

export const agentDefaultMachineParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  machineId: EffectSchema.NonEmptyString,
});

const agentPullRequestWriteAnswerViewSchema = answerView(agentPullRequestsContract.action, {
  as: PULL_REQUEST_WRITE_VIEW_RENAMES,
});

export type AgentPullRequestWriteAnswerView = typeof agentPullRequestWriteAnswerViewSchema.Type;

const agentPullRequestViewedAnswerViewSchema = answerView(agentPullRequestsContract.viewed, {
  as: PULL_REQUEST_WRITE_VIEW_RENAMES,
});

export type AgentPullRequestViewedAnswerView = typeof agentPullRequestViewedAnswerViewSchema.Type;

export const dictationTranscribeParamsSchema = dictationRequestSchema;

export type DictationTranscribeParams = typeof dictationTranscribeParamsSchema.Type;

export const dictationTranscribeAnswerViewSchema = answerView(dictationContract.transcribe);

export type DictationTranscribeAnswerView = typeof dictationTranscribeAnswerViewSchema.Type;

export const voiceSessionParamsSchema = voiceSessionRequestSchema;

export type VoiceSessionParams = typeof voiceSessionParamsSchema.Type;

export const voiceSessionAnswerViewSchema = answerView(voiceContract.open);

export type VoiceSessionAnswerView = typeof voiceSessionAnswerViewSchema.Type;

export const pushDeviceRegisterParamsSchema = pushDeviceRegisterRequestSchema;

export type PushDeviceRegisterParams = typeof pushDeviceRegisterParamsSchema.Type;

export const pushDeviceKeyParamsSchema = pushDeviceUnregisterRequestSchema;

export type PushDeviceKeyParams = typeof pushDeviceKeyParamsSchema.Type;

export const pushDeviceNotifyParamsSchema = pushDeviceNotifyRequestSchema;

export type PushDeviceNotifyParams = typeof pushDeviceNotifyParamsSchema.Type;

export const pushDeviceDoneAnswerViewSchema = answerView(pushDevicesContract.register);

export type PushDeviceDoneAnswerView = typeof pushDeviceDoneAnswerViewSchema.Type;

export const pushDeviceStatusAnswerViewSchema = answerView(pushDevicesContract.status);

export type PushDeviceStatusAnswerView = typeof pushDeviceStatusAnswerViewSchema.Type;

export const pushDeviceNotifyAnswerViewSchema = answerView(pushDevicesContract.notify);

export type PushDeviceNotifyAnswerView = typeof pushDeviceNotifyAnswerViewSchema.Type;

export const liveActivityTokenParamsSchema = liveActivityTokenRequestSchema;

export type LiveActivityTokenParams = typeof liveActivityTokenParamsSchema.Type;

export const liveActivityEndedParamsSchema = liveActivityEndedRequestSchema;

export type LiveActivityEndedParams = typeof liveActivityEndedParamsSchema.Type;

export const liveActivityTokenAnswerViewSchema = answerView(liveActivitiesContract.startToken);

export type LiveActivityTokenAnswerView = typeof liveActivityTokenAnswerViewSchema.Type;

export const liveActivityEndedAnswerViewSchema = answerView(liveActivitiesContract.ended);

export type LiveActivityEndedAnswerView = typeof liveActivityEndedAnswerViewSchema.Type;

export const INBOX_SCOPE_KIND = {
  TASK: "task",
} as const;

export type InboxScopeKind = (typeof INBOX_SCOPE_KIND)[keyof typeof INBOX_SCOPE_KIND];

export const agentInboxScopeSchema = EffectSchema.Struct({
  kind: EffectSchema.Literals(Object.values(INBOX_SCOPE_KIND)),
  id: EffectSchema.NonEmptyString,
});

export type AgentInboxScope = typeof agentInboxScopeSchema.Type;

const agentInboxAnswerViewSchema = EffectSchema.Union([inboxAnswerSchema, failed]);

export type AgentInboxAnswerView = typeof agentInboxAnswerViewSchema.Type;

export const agentInboxAnswerParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxAcknowledgeRequestSchema.fields,
});

export type AgentInboxAnswerParams = typeof agentInboxAnswerParamsSchema.Type;

export const agentInboxAnsweredViewSchema = factsUnheard(
  answerView(inboxContract.close, { as: AGENT_INBOX_WRITE_RENAMES }),
);

export type AgentInboxAnsweredView = typeof agentInboxAnsweredViewSchema.Type;

export const agentInboxCloseParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxCloseRequestSchema.fields,
  held: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentInboxCloseParams = typeof agentInboxCloseParamsSchema.Type;

export const agentInboxHandOffParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxHandOffRequestSchema.fields,
});

export type AgentInboxHandOffParams = typeof agentInboxHandOffParamsSchema.Type;

export const agentInboxTakeBackParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxTakeBackRequestSchema.fields,
});

export type AgentInboxTakeBackParams = typeof agentInboxTakeBackParamsSchema.Type;

export const agentInboxTakenBackViewSchema = factsUnheard(
  answerView(inboxContract.takeBack, { as: AGENT_INBOX_WRITE_RENAMES }),
);

export type AgentInboxTakenBackView = typeof agentInboxTakenBackViewSchema.Type;

export const agentInboxMessageParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  ...inboxMessageRequestSchema.fields,
});

export type AgentInboxMessageParams = typeof agentInboxMessageParamsSchema.Type;

export const agentInboxMessagedViewSchema = factsUnheard(answerView(inboxContract.message));

export type AgentInboxMessagedView = typeof agentInboxMessagedViewSchema.Type;

export const agentInboxStartFromSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  workspaceId: EffectSchema.NonEmptyString,
  taskId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
});

export type AgentInboxStartFrom = typeof agentInboxStartFromSchema.Type;

export const agentInboxStartParamsSchema = EffectSchema.Struct({
  ...inboxStartRequestSchema.fields,
  from: EffectSchema.optionalKey(agentInboxStartFromSchema),
});

export type AgentInboxStartParams = typeof agentInboxStartParamsSchema.Type;

export const agentInboxRankNowParamsSchema = inboxRankNowRequestSchema;

export const agentInboxRankNowViewSchema = answerView(inboxContract.rankNow);

export type AgentInboxRankNowView = typeof agentInboxRankNowViewSchema.Type;

export const agentInboxItemHomeParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
});

export const agentInboxItemHomeViewSchema = answerView(inboxContract.home);

export type AgentInboxItemHomeView = typeof agentInboxItemHomeViewSchema.Type;

export const agentInboxKeptThreadParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
});

export const agentInboxKeptThreadAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ failure: EffectSchema.Literal(AGENT_CALL_FAILURE.UNANSWERED) }),
  EffectSchema.Struct({ item: EffectSchema.optionalKey(inboxItemSchema) }),
]);

export const agentInboxReadStateParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  unread: EffectSchema.Boolean,
  unreadFrom: EffectSchema.optionalKey(agentUnreadFromSchema),
});

export type AgentInboxReadStateParams = typeof agentInboxReadStateParamsSchema.Type;

export const agentInboxRemindParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  until: EffectSchema.NullOr(countedNumber),
  messageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  dueAt: EffectSchema.optionalKey(countedNumber),
});

export type AgentInboxRemindParams = typeof agentInboxRemindParamsSchema.Type;

export const agentInboxReadStateViewSchema = answerView(inboxContract.markItemRead, {
  as: AGENT_INBOX_WRITE_RENAMES,
});

export type AgentInboxReadStateView = typeof agentInboxReadStateViewSchema.Type;

export const agentInboxReadAllParamsSchema = EffectSchema.Struct({
  ...inboxReadAllRequestSchema.fields,
  itemIds: EffectSchema.Array(EffectSchema.NonEmptyString),
});

export type AgentInboxReadAllParams = typeof agentInboxReadAllParamsSchema.Type;

export const agentInboxReadAllViewSchema = answerView(inboxContract.markAllRead, {
  as: AGENT_INBOX_WRITE_RENAMES,
});

export type AgentInboxReadAllView = typeof agentInboxReadAllViewSchema.Type;

export const agentInboxOlderPageParamsSchema = EffectSchema.Struct({
  before: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  workspaceId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentInboxOlderPageParams = typeof agentInboxOlderPageParamsSchema.Type;

export const agentInboxOlderPageAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ next: EffectSchema.optionalKey(EffectSchema.NonEmptyString) }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(AGENT_CALL_FAILURE.UNANSWERED) }),
]);

export type AgentInboxOlderPageAnswer = typeof agentInboxOlderPageAnswerSchema.Type;

export const agentInboxThreadOlderParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  before: EffectSchema.NonEmptyString,
  workspaceId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  continues: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export const agentInboxThreadOlderKeySchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  itemId: EffectSchema.NonEmptyString,
});

export const agentInboxThreadOlderSlidParamsSchema = EffectSchema.Struct({
  ...agentInboxThreadOlderKeySchema.fields,
  from: EffectSchema.NonEmptyString,
  top: EffectSchema.NonEmptyString,
  messages: EffectSchema.Array(inboxMessageSchema),
});

export const agentInboxThreadOlderAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    messages: EffectSchema.Array(inboxMessageSchema),
    older: EffectSchema.Boolean,
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(AGENT_CALL_FAILURE.UNANSWERED) }),
]);

export const agentAccountInboxAnswerViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    ...accountInboxAnswerSchema.fields,
    kept: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  }),
  failed,
]);

export type AgentAccountInboxAnswerView = typeof agentAccountInboxAnswerViewSchema.Type;

export const agentInboxAttachmentParamsSchema = EffectSchema.Struct({
  itemId: EffectSchema.NonEmptyString,
  attachmentId: EffectSchema.NonEmptyString,
  playable: EffectSchema.optionalKey(playableVideoTypeSchema),
});

export type AgentInboxAttachmentParams = typeof agentInboxAttachmentParamsSchema.Type;

export const agentPictureParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  pictureId: EffectSchema.NonEmptyString,
  callId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  playable: EffectSchema.optionalKey(playableVideoTypeSchema),
});

export const agentPartParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
  index: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  callId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export const agentPartViewSchema = answerView(messagesContract.agentPart);

export type AgentPartView = typeof agentPartViewSchema.Type;

const servedFileTypeSchema = literalsReadingUnknown(
  Object.values(AGENT_ATTACHMENT_TYPE),
  AGENT_ATTACHMENT_TYPE.OTHER,
);

export const agentInboxAttachmentViewSchema = EffectSchema.Union([
  EffectSchema.Struct({ contentType: servedFileTypeSchema, base64: EffectSchema.String }),
  failed,
]);

export type AgentInboxAttachmentView = typeof agentInboxAttachmentViewSchema.Type;

export const agentGitHubImageParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  src: EffectSchema.NonEmptyString.check(
    EffectSchema.isMaxLength(GITHUB_IMAGE_BOUNDS.MAX_URL_CHARS),
  ),
});

export const githubImageTypeSchema = EffectSchema.Literals(Object.values(GITHUB_IMAGE_TYPE));

export const agentGitHubImageViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    contentType: githubImageTypeSchema,
    base64: EffectSchema.String,
  }),
  failed,
]);

export type AgentGitHubImageView = typeof agentGitHubImageViewSchema.Type;
