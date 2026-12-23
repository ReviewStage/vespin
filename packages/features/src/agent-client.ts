import {
  type CommandPrefix,
  HTTP_METHOD,
  literalsReadingUnknown,
  type UnparsedWireValue,
  unparsedWire,
} from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type AccountCallEffects,
  accountCall,
  callAnswered,
  type HostedServiceOptions,
  jsonOf,
} from "./account-call.js";
import type { AccountPreferencesAnswerWire } from "./account-wire.js";
import {
  type AgentPermissionModeRequest,
  type ApprovalAnswerRequest,
  agentPermissionModeRequestSchema,
  approvalAnswerRequestSchema,
} from "./agent-approval-wire.js";
import type { AgentEnvironmentAnswerView } from "./agent-environment-view.js";
import type { AgentVariablesSaveRequest } from "./agent-environment-wire.js";
import type { AgentFollowersAnswerView } from "./agent-followers-view.js";
import {
  AGENT_ARCHIVE_RENAMES,
  AGENT_CALL_FAILURE,
  AGENT_CHOOSE_RENAMES,
  AGENT_DELETE_RENAMES,
  AGENT_INBOX_WRITE_RENAMES,
  AGENT_NOT_FOUND_RENAMES,
  AGENT_RENAMES,
  AGENT_REWIND_RENAMES,
  AGENT_START_RENAMES,
  type AgentAgentAnswer,
  type AgentApprovalAnswerView,
  type AgentCallFailure,
  type AgentChatSendAnswerView,
  type AgentDefaultAnswer,
  type AgentDefaultMachineAnswerView,
  type AgentDeleteAnswerView,
  type AgentDoneThreadView,
  type AgentGitHubImageView,
  type AgentInboxAnsweredView,
  type AgentInboxAttachmentView,
  type AgentInboxItemHomeView,
  type AgentInboxMessagedView,
  type AgentInboxRankNowView,
  type AgentInboxReadAllView,
  type AgentInboxReadStateView,
  type AgentInboxTakenBackView,
  type AgentListAnswer,
  type AgentMessageAnswerView,
  type AgentMessagesAnswerView,
  type AgentModelsAnswer,
  type AgentPageAnswerView,
  type AgentPartView,
  type AgentPullRequestAnswerView,
  type AgentQueueAnswerView,
  type AgentRemindThreadView,
  type AgentRunActionAnswerView,
  type AgentRunActionStopAnswerView,
  type AgentWarmAnswerView,
  type AgentWorkspaceListParams,
  type AgentWorkspaceToolsAnswerView,
  type AllowedCommandsAnswerView,
  type AllowedCommandsWriteAnswerView,
  type AttachmentUploadAnswerView,
  type ChaptersProviderAnswer,
  type ChatGptDeviceLoginParams,
  type ChatGptDevicePollAnswerView,
  type ChatGptDeviceStartAnswerView,
  type ChatGptDeviceStartParams,
  type ChatSentAnswerView,
  type DevicePresenceAnswerView,
  type DictationTranscribeAnswerView,
  type DictationTranscribeParams,
  type GeminiPlanCodeParams,
  type GeminiPlanLoginParams,
  type GeminiPlanPollAnswerView,
  type GeminiPlanStartAnswerView,
  type GeminiPlanStartParams,
  type GitHubTokenAnswerView,
  type GitHubTokenSaveParams,
  type HostDoneAnswerView,
  type HostsAnswerView,
  type LiveActivityEndedAnswerView,
  type LiveActivityEndedParams,
  type LiveActivityTokenAnswerView,
  type LiveActivityTokenParams,
  type MacAppIconAnswerView,
  type MachineAllowedAppsAnswerView,
  type MachineAskAnsweredView,
  type MachineChangeParams,
  type ManagerChatEditAnswerView,
  type ManagerChatPinAnswerView,
  type ManagerChatReactAnswerView,
  type ManagerChatSuggestAnswerView,
  type ManagerChatThreadDeleteAnswerView,
  type ManagerChatVersionsAnswerView,
  type MemoriesAnswerView,
  type MemoryForgetParams,
  type MemorySaveAnswerView,
  type MemorySaveParams,
  type MessagePreviewAnswerView,
  type PlanUsageRefreshParams,
  type ProviderKeyForAgentsParams,
  type ProviderKeyRemoveParams,
  type ProviderKeyResetCreditParams,
  type ProviderKeySaveParams,
  type ProviderKeysAnswerView,
  type PushDeviceDoneAnswerView,
  type PushDeviceKeyParams,
  type PushDeviceNotifyAnswerView,
  type PushDeviceNotifyParams,
  type PushDeviceRegisterParams,
  type PushDeviceStatusAnswerView,
  type SentListAnswerView,
  type SentListParams,
  type SlackConfigTokenAnswerView,
  type SlackConfigTokenParams,
  type SlackConfigTokenSaveParams,
  type SlackManagerAppCreateAnswerView,
  type SlackManagerAppCreateParams,
  type SlackManagerAppInstallUrlAnswerView,
  type SlackManagerAppListAnswerView,
  type SlackManagerAppListParams,
  type SlackManagerAppRenameAnswerView,
  type SlackManagerAppRenameParams,
  type SlackMemberTokenAnswerView,
  type SlackMemberTokenConnectAnswerView,
  type SlackMemberTokenParams,
  type SoundAddAnswerView,
  type SoundAddParams,
  type SoundChoiceAnswerView,
  type SoundChoiceParams,
  type SoundClipAnswerView,
  type SoundIdParams,
  type SoundRenameParams,
  type SoundStateView,
  type SubscriptionLabelParams,
  type SubscriptionOrderParams,
  type SubscriptionStopAtParams,
  type ViewChoiceWriteParams,
  type ViewChoiceWrittenView,
  type VoiceSessionAnswerView,
  type VoiceSessionParams,
} from "./agent-view.js";
import type { AgentViewersAnswerView } from "./agent-viewers-view.js";
import {
  AGENT_LIST_ARCHIVED,
  AGENT_LIST_QUERY,
  AGENT_WORKSPACE_QUERY,
  type AgentArchiveRequest,
  type AgentChatHold,
  type AgentChatSendRequest,
  type AgentFaceRequest,
  type AgentInstructionsRequest,
  type AgentListKind,
  type AgentMessageRequest,
  type AgentNewestAnswer,
  type AgentOlderAnswer,
  type AgentPinRequest,
  type AgentQueueChange,
  type AgentRenameRequest,
  type AgentServersRequest,
  type AgentStartRequest,
  type AttachmentUploadRequest,
  agentChatSendRequestSchema,
  agentFaceRequestSchema,
  agentInstructionsRequestSchema,
  agentMessageRequestSchema,
  agentQueueChangeSchema,
  agentRenameRequestSchema,
  agentServersRequestSchema,
  agentStartRequestOnWire,
  attachmentUploadRequestSchema,
  type LocalAgentRefusal,
  type RefusedDevice,
  TRANSCRIPT_PARTS_QUERY,
} from "./agent-wire.js";
import {
  ALLOWED_COMMAND_QUERY,
  allowedCommandAddRequestSchema,
  allowedCommandEditRequestSchema,
} from "./allowed-command-wire.js";
import type { BillingRefusal } from "./billing-refusal-wire.js";
import {
  CHAPTERS_MODEL,
  CHAPTERS_PICK_LIST,
  chaptersModelOn,
  chaptersProviderOf,
} from "./chapters-model-choice.js";
import type {
  ComposerDraftFileParams,
  ComposerDraftFileView,
  ComposerDraftPutParams,
  ComposerDraftRemovedView,
  ComposerDraftRemoveParams,
  ComposerDraftWrittenView,
} from "./composer-draft-view.js";
import { COMPOSER_DRAFT_QUERY } from "./composer-draft-wire.js";
import { agentsContract } from "./contract/agents.js";
import { HOSTED_REFUSAL_DATA, refusalCarriesData } from "./contract/errors.js";
import { dictationRequestSchema } from "./dictation-wire.js";
import { FAILURE_FACT, type FailureFacts } from "./failure-facts.js";
import { githubTokenSaveRequestSchema } from "./github-token-wire.js";
import {
  HOST_PAIRING_RENAMES,
  type HostPairingApproveView,
  type HostPairingDenyView,
  type HostPairingView,
} from "./host-pairing-view.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { spelledFailure } from "./hosted-failure.js";
import {
  HOSTED_DEADLINE,
  type HostedClient,
  type HostedDeadline,
  hostedClient,
} from "./hosted-link.js";
import { imageBodyOf } from "./image-body.js";
import {
  INBOX_FILE_TYPE,
  type InboxAcknowledgeRequest,
  type InboxCloseRequest,
  type InboxHandOffRequest,
  type InboxItemRemindRequest,
  type InboxMessageRequest,
  type InboxReadAllRequest,
  type InboxReadMarkRequest,
  type InboxRemindRequest,
  type InboxStartRequest,
  type InboxTakeBackRequest,
  inboxAcknowledgeRequestSchema,
  inboxCloseRequestSchema,
  inboxHandOffRequestSchema,
  inboxMessageRequestSchema,
  inboxRankNowRequestSchema,
  inboxReadAllRequestSchema,
  inboxStartRequestSchema,
  inboxTakeBackRequestSchema,
} from "./inbox-wire.js";
import type {
  LaterChangeParams,
  LaterIdParams,
  LaterPutParams,
  LaterRemovedView,
  LaterWrittenView,
} from "./later-view.js";
import { pullRequestAddressOf } from "./link-grammar.js";
import { githubPageAsked, type LinkStanding, linkStandingOf } from "./link-standing-model.js";
import {
  liveActivityEndedRequestSchema,
  liveActivityTokenRequestSchema,
} from "./live-activity-wire.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import { TRANSCRIPT_NOW_QUERY, type TranscriptNowAnswer } from "./live-wire.js";
import type { MachineAskAnswerRequest } from "./machine-ask-wire.js";
import {
  type ManagerChatEditRequest,
  type ManagerChatPinRequest,
  type ManagerChatReactRequest,
  type ManagerChatThreadDeleteRequest,
  managerChatEditRequestSchema,
  managerChatPinRequestSchema,
  managerChatReactRequestSchema,
  managerChatThreadDeleteRequestSchema,
} from "./manager-chat-live.js";
import type { ManagerMembersAnswerView, ManagerServersAnswerView } from "./manager-members-view.js";
import { type ManagerCreateRequest, managerCreateRequestSchema } from "./manager-wire.js";
import { MEMORY_QUERY } from "./memory-wire.js";
import type { LinkedMessageKey } from "./message-preview-wire.js";
import {
  agentDefaultWriteSchema,
  type ModelChoice,
  type ModelProvider,
  modelChoiceSchema,
} from "./models-wire.js";
import {
  chatGptDeviceLoginRequestSchema,
  geminiPlanLoginCodeRequestSchema,
  geminiPlanLoginRequestSchema,
  geminiPlanLoginStartRequestSchema,
  type ModelApiProvider,
  PROVIDER_KEY_QUERY,
  planUsageRefreshRequestSchema,
  providerKeyForAgentsRequestSchema,
  providerKeyResetCreditRequestSchema,
  providerKeySaveRequestSchema,
  subscriptionLabelRequestSchema,
  subscriptionOrderRequestSchema,
  subscriptionStopAtRequestSchema,
} from "./provider-key-wire.js";
import {
  pushDeviceNotifyRequestSchema,
  pushDeviceRegisterRequestSchema,
  pushDeviceStatusRequestSchema,
  pushDeviceUnregisterRequestSchema,
} from "./push-device-wire.js";
import type { ReadMark } from "./read-mark.js";
import type { RepositoryUnreached } from "./repository-reach-wire.js";
import { SENT_QUERY, sentRequestSchema } from "./sent-wire.js";
import { imageAnswerOf, servedGitHubImage, servedRefusal, unansweredCall } from "./served-bytes.js";
import { agentGitHubImagePath, agentPicturePath, inboxAttachmentPath } from "./service-paths.js";
import {
  HOSTED_API_ERROR,
  type HostedApiError,
  hostedErrorSchema,
  readServiceAnswer,
} from "./service-wire.js";
import {
  SLACK_CONFIG_TOKEN_QUERY,
  slackConfigTokenRequestSchema,
  slackConfigTokenSaveRequestSchema,
} from "./slack-config-token-wire.js";
import {
  SLACK_MANAGER_APP_QUERY,
  slackManagerAppCreateRequestSchema,
  slackManagerAppListRequestSchema,
  slackManagerAppRenameRequestSchema,
} from "./slack-manager-app-wire.js";
import {
  SLACK_MEMBER_TOKEN_QUERY,
  slackMemberTokenRequestSchema,
} from "./slack-member-token-wire.js";
import {
  SOUND_CLIP_QUERY,
  soundAddRequestSchema,
  soundRenameRequestSchema,
} from "./sound-clip-wire.js";
import type { TaskAgentRefusal } from "./task-wire.js";
import { MP4_TYPE, PLAYABLE_VIDEO_TYPE, type PlayableVideoType } from "./video-signature.js";
import { voiceSessionRequestSchema } from "./voice-wire.js";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

type Failed = {
  readonly failure: AgentCallFailure;
  readonly cause?: FailureFacts;
  readonly unreached?: RepositoryUnreached;
  readonly resetsAt?: number;
  readonly capped?: true;
  readonly provider?: ModelProvider;
  readonly localAgentRefusal?: LocalAgentRefusal;
  readonly refusedDevice?: RefusedDevice;
  readonly billingRefusal?: BillingRefusal;
  readonly billingManager?: boolean;
};

const START_DECLARED: ReadonlySet<string> = new Set(
  Object.keys(agentsContract.start["~orpc"].errorMap),
);

const LEADING_FIELD: Readonly<Partial<Record<HostedApiError, string>>> = {
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: "localAgentRefusal",
};

export function startRefusedAs(refusal: TaskAgentRefusal): Failed {
  const payload = unparsedWire(refusal);
  const slug = Result.getOrUndefined(readServiceAnswer(hostedErrorSchema)(payload));

  if (slug === undefined || !START_DECLARED.has(slug)) return UNANSWERED;
  // SAFETY: a Start's refusals spelled as it spells them are among the agent rows' failures (`AGENT_ROW_CALLS`).
  const failure = spelledFailure(slug, { as: AGENT_START_RENAMES }) as AgentCallFailure | undefined;

  if (failure === undefined) return UNANSWERED;

  if (failure === AGENT_CALL_FAILURE.UNANSWERED || !refusalCarriesData(slug)) return { failure };
  const data = Result.getOrUndefined(readServiceAnswer(HOSTED_REFUSAL_DATA[slug])(payload));
  const leading = LEADING_FIELD[slug];

  if (data === undefined || (leading !== undefined && !(leading in data))) return { failure };

  return { failure, ...data };
}

function unansweredBare<Answer extends object>(answer: Answer): Answer {
  if (!("failure" in answer) || answer.failure !== AGENT_CALL_FAILURE.UNANSWERED) return answer;
  const bare = "cause" in answer ? { ...UNANSWERED, cause: answer.cause } : UNANSWERED;

  // SAFETY: a bare unanswered failure is a member of every answer a call here reads its refusals into.
  return bare as Answer;
}

function keyed(key: string | undefined) {
  return key === undefined ? undefined : { idempotencyKey: key };
}

function inboxWrite(deadline: HostedDeadline, key: string | undefined) {
  return { deadline, ...keyed(key) };
}

const WRITTEN_ALREADY = {
  failure: AGENT_INBOX_WRITE_RENAMES[HOSTED_API_ERROR.ALREADY_WRITTEN],
  cause: { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: HOSTED_API_ERROR.ALREADY_WRITTEN },
} as const;

function writtenAlreadyKept<Answer extends object>(
  answer: Answer,
):
  | Exclude<Answer, { readonly failure: typeof HOSTED_API_ERROR.ALREADY_WRITTEN }>
  | typeof WRITTEN_ALREADY {
  if ("failure" in answer && answer.failure === HOSTED_API_ERROR.ALREADY_WRITTEN) {
    return WRITTEN_ALREADY;
  }

  // SAFETY: an answer that is no key already written under is one of the others.
  return answer as Exclude<Answer, { readonly failure: typeof HOSTED_API_ERROR.ALREADY_WRITTEN }>;
}

function rowWritten<Answer extends object>(answer: Answer) {
  return unansweredBare(writtenAlreadyKept(answer));
}

const inboxFileTypeSchema = literalsReadingUnknown(
  [...Object.values(INBOX_FILE_TYPE), MP4_TYPE],
  INBOX_FILE_TYPE.OTHER,
);

function playableHeaders(playable: PlayableVideoType): Record<string, string> | undefined {
  return playable === PLAYABLE_VIDEO_TYPE.MP4 ? { accept: MP4_TYPE } : undefined;
}

function readInboxFile(response: Response): Effect.Effect<AgentInboxAttachmentView> {
  return Effect.map(imageBodyOf(response, inboxFileTypeSchema), imageAnswerOf);
}

function readNow(
  answer: (AgentMessagesAnswerView & { readonly holds?: boolean }) | Failed,
): TranscriptNowAnswer | Failed {
  if ("failure" in answer) return answer;

  return answer.holds === undefined ? UNANSWERED : { ...answer, holds: answer.holds };
}

function wireRequestOf<Request, Encoded>(
  schema: Schema.Codec<Request, Encoded>,
  request: UnparsedWireValue,
): Encoded | undefined {
  const admitted = Result.getOrUndefined(readEither(schema)(request));

  if (admitted === undefined) return undefined;

  return Option.getOrUndefined(Schema.encodeOption(schema)(admitted));
}

function pullRequestRead(agentId: string, number: number | undefined) {
  return number === undefined ? { id: agentId } : { id: agentId, number: String(number) };
}

function defaultOf(
  read: AccountPreferencesAnswerWire | Exclude<AgentDefaultAnswer, { readonly choice: unknown }>,
): AgentDefaultAnswer {
  if ("failure" in read) return read;
  const choice = Option.getOrUndefined(Schema.decodeUnknownOption(modelChoiceSchema)(read.agent));

  if (choice === undefined) return UNANSWERED;

  return read.txid === undefined ? { choice } : { choice, txid: read.txid };
}

const readChaptersPick = Schema.decodeUnknownOption(Schema.Literals(CHAPTERS_PICK_LIST));

function chaptersProviderAnswer(
  read: AccountPreferencesAnswerWire | Failed,
): ChaptersProviderAnswer {
  if ("failure" in read) return read;
  const kept = Option.getOrUndefined(readChaptersPick(read.chaptersModel));

  if (kept === undefined) return UNANSWERED;
  const provider = chaptersProviderOf(kept);

  return read.txid === undefined ? { provider } : { provider, txid: read.txid };
}

export class HostedAgentClient {
  readonly #call: AccountCallEffects;

  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    const { credential } = options;
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
    this.#call = accountCall({
      baseUrl: options.serviceBaseUrl,
      credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  models(workspaceId?: string): Effect.Effect<AgentModelsAnswer, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.models.list,
      workspaceId === undefined ? undefined : { workspaceId },
    );
  }

  hosts(): Effect.Effect<HostsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.list, undefined);
  }

  devicePresence(): Effect.Effect<DevicePresenceAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.presence, undefined, {
      deadline: HOSTED_DEADLINE.PRESENCE,
    });
  }

  machineAllowedApps(): Effect.Effect<MachineAllowedAppsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.allowedApps, undefined);
  }

  macAppIcon(app: string): Effect.Effect<MacAppIconAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.appIcon, { app });
  }

  readLinkStanding(
    workspaceId: string,
    address: string,
  ): Effect.Effect<LinkStanding | undefined, never, HttpClient.HttpClient> {
    const asked = githubPageAsked(address);

    if (asked === undefined) return Effect.succeed(undefined);
    const { repository, number } = asked;
    const place = { workspaceId, repository, number: String(number) };

    const { repositoryIssue, repositoryPullRequest } = this.#hosted.github;

    if (pullRequestAddressOf(address) === undefined) {
      return Effect.map(hostedCall(repositoryIssue, place), (answer) =>
        "failure" in answer ? undefined : linkStandingOf(asked, answer),
      );
    }

    return Effect.map(hostedCall(repositoryPullRequest, place), (answer) =>
      "failure" in answer ? undefined : linkStandingOf(asked, answer),
    );
  }

  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

  removeHost(id: string): Effect.Effect<HostDoneAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.remove, { id });
  }

  changeMachine(
    change: MachineChangeParams,
  ): Effect.Effect<HostDoneAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.changeMachine, change);
  }

  answerMachineAsk(
    answer: MachineAskAnswerRequest,
  ): Effect.Effect<MachineAskAnsweredView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.answerMachineAsk, answer);
  }

  removeMachine(id: string): Effect.Effect<HostDoneAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.removeMachine, { id });
  }

  readHostPairing(code: string): Effect.Effect<HostPairingView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.readPairing, { code }, { as: HOST_PAIRING_RENAMES });
  }

  approveHostPairing(
    code: string,
  ): Effect.Effect<HostPairingApproveView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.approvePairing, { code }, { as: HOST_PAIRING_RENAMES });
  }

  denyHostPairing(code: string): Effect.Effect<HostPairingDenyView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.denyPairing, { code }, { as: HOST_PAIRING_RENAMES });
  }

  writeDefault(
    choice: ModelChoice,
    workspaceId: string | undefined,
  ): Effect.Effect<AgentDefaultAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentDefaultWriteSchema)({ agent: choice }));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.account.writePreferences,
        { ...(workspaceId === undefined ? undefined : { workspaceId }), ...admitted },
        { as: AGENT_RENAMES },
      ),
      defaultOf,
    );
  }

  writeChaptersProvider(
    provider: ModelApiProvider,
  ): Effect.Effect<ChaptersProviderAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.account.writePreferences,
        { chaptersModel: chaptersModelOn(provider, CHAPTERS_MODEL.HAIKU) },
        { as: AGENT_RENAMES },
      ),
      chaptersProviderAnswer,
    );
  }

  forgetMemory(
    params: MemoryForgetParams,
  ): Effect.Effect<MemoriesAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.forgetMemory, {
      query: {
        [MEMORY_QUERY.WORKSPACE_ID]: params.workspaceId,
        [MEMORY_QUERY.ID]: params.id,
        ...(params.managerId !== undefined && { [MEMORY_QUERY.MANAGER_ID]: params.managerId }),
      },
    });
  }

  saveMemory(
    params: MemorySaveParams,
  ): Effect.Effect<MemorySaveAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.saveMemory, params);
  }

  readAllowedCommands(): Effect.Effect<AllowedCommandsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.allowedCommands, undefined);
  }

  addAllowedCommand(
    prefix: CommandPrefix,
  ): Effect.Effect<AllowedCommandsWriteAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(allowedCommandAddRequestSchema)({ prefix }));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.addAllowedCommand, admitted);
  }

  editAllowedCommand(
    id: string,
    prefix: CommandPrefix,
  ): Effect.Effect<AllowedCommandsWriteAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(allowedCommandEditRequestSchema)({ id, prefix }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.editAllowedCommand, admitted);
  }

  removeAllowedCommand(
    id: string,
  ): Effect.Effect<AllowedCommandsWriteAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.removeAllowedCommand, {
      query: { [ALLOWED_COMMAND_QUERY.ID]: id },
    });
  }

  readSound(
    params: SoundIdParams,
  ): Effect.Effect<SoundClipAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.sound, { [SOUND_CLIP_QUERY.ID]: params.id });
  }

  addSound(
    params: SoundAddParams,
  ): Effect.Effect<SoundAddAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(soundAddRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.addSound, admitted);
  }

  renameSound(
    params: SoundRenameParams,
  ): Effect.Effect<SoundStateView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(soundRenameRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.renameSound, admitted);
  }

  removeSound(params: SoundIdParams): Effect.Effect<SoundStateView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.removeSound, {
      query: { [SOUND_CLIP_QUERY.ID]: params.id },
    });
  }

  chooseSound(
    params: SoundChoiceParams,
  ): Effect.Effect<SoundChoiceAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.chooseSound, params);
  }

  writeViewChoice(
    params: ViewChoiceWriteParams,
  ): Effect.Effect<ViewChoiceWrittenView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.writeViewChoice, params);
  }

  putLater(
    params: LaterPutParams,
    key?: string,
  ): Effect.Effect<LaterWrittenView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.later.put, params, keyed(key));
  }

  changeLater(
    { id, ...change }: LaterChangeParams,
    key?: string,
  ): Effect.Effect<LaterWrittenView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.later.change, { params: { id }, body: change }, keyed(key));
  }

  removeLater(
    { id }: LaterIdParams,
    key?: string,
  ): Effect.Effect<LaterRemovedView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.later.remove, { id }, keyed(key));
  }

  putComposerDraft(
    params: ComposerDraftPutParams,
    key?: string,
  ): Effect.Effect<ComposerDraftWrittenView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.composerDrafts.put, params, keyed(key));
  }

  readComposerDraftFile({
    workspaceId,
    fileId,
  }: ComposerDraftFileParams): Effect.Effect<ComposerDraftFileView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.composerDrafts.file, {
      query: {
        [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId,
        [COMPOSER_DRAFT_QUERY.FILE_ID]: fileId,
      },
    });
  }

  removeComposerDraft(
    { workspaceId, placeKey, updatedAt }: ComposerDraftRemoveParams,
    key?: string,
  ): Effect.Effect<ComposerDraftRemovedView, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.composerDrafts.remove,
      {
        query: {
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceId,
          [COMPOSER_DRAFT_QUERY.PLACE_KEY]: placeKey,
          ...(updatedAt === undefined
            ? undefined
            : { [COMPOSER_DRAFT_QUERY.UPDATED_AT]: String(updatedAt) }),
        },
      },
      keyed(key),
    );
  }

  readProviderKeys(
    workspaceId: string | undefined,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.account.providerKeys,
      workspaceId === undefined ? undefined : { workspaceId },
    );
  }

  saveProviderKey(
    params: ProviderKeySaveParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(providerKeySaveRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.saveProviderKey, admitted);
  }

  startChatGptDeviceLogin(
    params: ChatGptDeviceStartParams,
  ): Effect.Effect<ChatGptDeviceStartAnswerView, never, HttpClient.HttpClient> {
    const start = {
      ...(params?.workspaceId === undefined ? undefined : { workspaceId: params.workspaceId }),
      ...(params?.add === true ? { add: true } : undefined),
    };

    return hostedCall(
      this.#hosted.account.startChatGptDeviceLogin,
      Object.keys(start).length === 0 ? undefined : start,
    );
  }

  pollChatGptDeviceLogin(
    params: ChatGptDeviceLoginParams,
  ): Effect.Effect<ChatGptDevicePollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(chatGptDeviceLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.pollChatGptDeviceLogin, admitted);
  }

  cancelChatGptDeviceLogin(
    params: ChatGptDeviceLoginParams,
  ): Effect.Effect<ChatGptDevicePollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(chatGptDeviceLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.cancelChatGptDeviceLogin, admitted);
  }

  startGeminiPlanLogin(
    params: GeminiPlanStartParams,
  ): Effect.Effect<GeminiPlanStartAnswerView, never, HttpClient.HttpClient> {
    if (params === undefined || Object.keys(params).length === 0) {
      return hostedCall(this.#hosted.account.startGeminiPlanLogin, undefined);
    }

    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginStartRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.startGeminiPlanLogin, admitted);
  }

  pollGeminiPlanLogin(
    params: GeminiPlanLoginParams,
  ): Effect.Effect<GeminiPlanPollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.pollGeminiPlanLogin, admitted);
  }

  sendGeminiPlanLoginCode(
    params: GeminiPlanCodeParams,
  ): Effect.Effect<GeminiPlanPollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginCodeRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.sendGeminiPlanLoginCode, admitted);
  }

  cancelGeminiPlanLogin(
    params: GeminiPlanLoginParams,
  ): Effect.Effect<GeminiPlanPollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.cancelGeminiPlanLogin, admitted);
  }

  setProviderKeyForAgents(
    params: ProviderKeyForAgentsParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(providerKeyForAgentsRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.setProviderKeyForAgents, admitted);
  }

  useResetCredit(
    params: ProviderKeyResetCreditParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(providerKeyResetCreditRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.useResetCredit, admitted);
  }

  refreshPlanUsage(
    params: PlanUsageRefreshParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(planUsageRefreshRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.refreshPlanUsage, admitted);
  }

  renameSubscription(
    params: SubscriptionLabelParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(subscriptionLabelRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.renameSubscription, admitted);
  }

  setSubscriptionStopAt(
    params: SubscriptionStopAtParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(subscriptionStopAtRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.setSubscriptionStopAt, admitted);
  }

  reorderSubscriptions(
    params: SubscriptionOrderParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(subscriptionOrderRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.reorderSubscriptions, admitted);
  }

  removeProviderKey(
    params: ProviderKeyRemoveParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.removeProviderKey, {
      query: {
        [PROVIDER_KEY_QUERY.PROVIDER]: params.provider,
        ...(params.kind === undefined ? undefined : { [PROVIDER_KEY_QUERY.KIND]: params.kind }),
        ...(params.subscriptionId === undefined
          ? undefined
          : { [PROVIDER_KEY_QUERY.SUBSCRIPTION_ID]: params.subscriptionId }),
        ...(params.workspaceId === undefined
          ? undefined
          : { [PROVIDER_KEY_QUERY.WORKSPACE_ID]: params.workspaceId }),
      },
    });
  }

  registerPushDevice(
    params: PushDeviceRegisterParams,
  ): Effect.Effect<PushDeviceDoneAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceRegisterRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.register, admitted);
  }

  unregisterPushDevice(
    params: PushDeviceKeyParams,
  ): Effect.Effect<PushDeviceDoneAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceUnregisterRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.unregister, admitted);
  }

  pushDeviceStatus(
    params: PushDeviceKeyParams,
  ): Effect.Effect<PushDeviceStatusAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceStatusRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.status, admitted);
  }

  setPushDeviceNotify(
    params: PushDeviceNotifyParams,
  ): Effect.Effect<PushDeviceNotifyAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceNotifyRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.notify, admitted);
  }

  registerLiveActivityStartToken(
    params: LiveActivityTokenParams,
  ): Effect.Effect<LiveActivityTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(liveActivityTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.liveActivities.startToken, admitted);
  }

  registerLiveActivityToken(
    params: LiveActivityTokenParams,
  ): Effect.Effect<LiveActivityTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(liveActivityTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.liveActivities.activityToken, admitted);
  }

  endLiveActivity(
    params: LiveActivityEndedParams,
  ): Effect.Effect<LiveActivityEndedAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(liveActivityEndedRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.liveActivities.ended, admitted);
  }

  markActive(): Effect.Effect<void, never, HttpClient.HttpClient> {
    return Effect.asVoid(hostedCall(this.#hosted.account.active, undefined));
  }

  writeTimeZone(timeZone: string): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.account.writeTimeZone, { timeZone }),
      (answer) => "done" in answer,
    );
  }

  transcribeDictation(
    params: DictationTranscribeParams,
  ): Effect.Effect<DictationTranscribeAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(dictationRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.dictation.transcribe, admitted, {
      deadline: HOSTED_DEADLINE.HELD,
    });
  }

  openVoiceSession(
    params: VoiceSessionParams,
  ): Effect.Effect<VoiceSessionAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(voiceSessionRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.voice.open, admitted, { deadline: HOSTED_DEADLINE.HELD });
  }

  readGitHubToken(): Effect.Effect<GitHubTokenAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.githubToken.read, undefined);
  }

  saveGitHubToken(
    params: GitHubTokenSaveParams,
  ): Effect.Effect<GitHubTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(githubTokenSaveRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.githubToken.save, admitted);
  }

  removeGitHubToken(): Effect.Effect<GitHubTokenAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.githubToken.remove, undefined);
  }

  readSlackConfigToken(
    params: SlackConfigTokenParams,
  ): Effect.Effect<SlackConfigTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackConfigTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackConfigToken.read, {
      [SLACK_CONFIG_TOKEN_QUERY.WORKSPACE_ID]: admitted.workspaceId,
    });
  }

  saveSlackConfigToken(
    params: SlackConfigTokenSaveParams,
  ): Effect.Effect<SlackConfigTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackConfigTokenSaveRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackConfigToken.save, admitted);
  }

  removeSlackConfigToken(
    params: SlackConfigTokenParams,
  ): Effect.Effect<SlackConfigTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackConfigTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackConfigToken.remove, admitted);
  }

  readSlackMemberToken(
    params: SlackMemberTokenParams,
  ): Effect.Effect<SlackMemberTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackMemberTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackMemberToken.read, {
      [SLACK_MEMBER_TOKEN_QUERY.WORKSPACE_ID]: admitted.workspaceId,
    });
  }

  connectSlackMemberToken(
    params: SlackMemberTokenParams,
  ): Effect.Effect<SlackMemberTokenConnectAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackMemberTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackMemberToken.connect, admitted, {
      deadline: HOSTED_DEADLINE.WHOLE,
    });
  }

  disconnectSlackMemberToken(
    params: SlackMemberTokenParams,
  ): Effect.Effect<SlackMemberTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackMemberTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackMemberToken.disconnect, admitted, {
      deadline: HOSTED_DEADLINE.WHOLE,
    });
  }

  listSlackManagerApps(
    params: SlackManagerAppListParams,
  ): Effect.Effect<SlackManagerAppListAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackManagerAppListRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackManagerApp.list, {
      [SLACK_MANAGER_APP_QUERY.WORKSPACE_ID]: admitted.workspaceId,
    });
  }

  listSent(
    params: SentListParams,
  ): Effect.Effect<SentListAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(sentRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.sent.list, {
      [SENT_QUERY.WORKSPACE_ID]: admitted.workspaceId,
    });
  }

  createSlackManagerApp(
    params: SlackManagerAppCreateParams,
  ): Effect.Effect<SlackManagerAppCreateAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackManagerAppCreateRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackManagerApp.create, admitted);
  }

  slackManagerAppInstallUrl(
    params: SlackManagerAppCreateParams,
  ): Effect.Effect<SlackManagerAppInstallUrlAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackManagerAppCreateRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackManagerApp.installUrl, admitted, {
      deadline: HOSTED_DEADLINE.WHOLE,
    });
  }

  renameSlackManagerApp(
    params: SlackManagerAppRenameParams,
  ): Effect.Effect<SlackManagerAppRenameAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(slackManagerAppRenameRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.slackManagerApp.rename, admitted, {
      deadline: HOSTED_DEADLINE.WHOLE,
    });
  }

  list(
    taskId: string,
    includeArchived = false,
  ): Effect.Effect<AgentListAnswer, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.listOfTask, {
      id: taskId,
      ...(includeArchived
        ? { [AGENT_LIST_QUERY.ARCHIVED]: AGENT_LIST_ARCHIVED.INCLUDE }
        : undefined),
    });
  }

  listWorkspace(
    params: AgentWorkspaceListParams & { readonly kind?: AgentListKind },
  ): Effect.Effect<AgentListAnswer, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.listOfWorkspace, {
      [AGENT_WORKSPACE_QUERY.WORKSPACE_ID]: params.workspaceId,
      ...(params.repository === undefined
        ? undefined
        : { [AGENT_WORKSPACE_QUERY.REPOSITORY]: params.repository }),
      ...(params.words === undefined ? undefined : { [AGENT_WORKSPACE_QUERY.WORDS]: params.words }),
      ...(params.kind === undefined ? undefined : { [AGENT_WORKSPACE_QUERY.KIND]: params.kind }),
      ...(params.includeArchived === true
        ? { [AGENT_WORKSPACE_QUERY.ARCHIVED]: AGENT_LIST_ARCHIVED.INCLUDE }
        : undefined),
    });
  }

  start(
    taskId: string,
    request: AgentStartRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(agentStartRequestOnWire(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.start,
        { params: { id: taskId }, body: admitted },
        { as: AGENT_START_RENAMES, deadline: HOSTED_DEADLINE.START },
      ),
      (started) => ("failure" in started ? started : started.body),
    );
  }

  createManager(
    request: ManagerCreateRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(managerCreateRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.agents.createManager, admitted, {
        as: AGENT_START_RENAMES,
        deadline: HOSTED_DEADLINE.START,
      }),
      (started) => ("failure" in started ? started : started.body),
    );
  }

  startFrom(
    request: AgentStartRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const sourceId = request.from?.agentId;
    const admitted = Result.getOrUndefined(agentStartRequestOnWire(request));

    if (sourceId === undefined || admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.startFrom,
        { params: { id: sourceId }, body: admitted },
        { as: AGENT_START_RENAMES, deadline: HOSTED_DEADLINE.START },
      ),
      (started) => ("failure" in started ? started : started.body),
    );
  }

  messagesNow(
    agentId: string,
    after: string,
    callId?: string,
    cut = false,
  ): Effect.Effect<TranscriptNowAnswer | Failed, never, HttpClient.HttpClient> {
    const query = {
      after,
      wait: TRANSCRIPT_NOW_QUERY.NONE,
      ...(cut ? { parts: TRANSCRIPT_PARTS_QUERY.CUT } : undefined),
    };

    const asked =
      callId === undefined
        ? hostedCall(this.#hosted.messages.agent, { id: agentId, ...query })
        : hostedCall(this.#hosted.messages.agentWorker, { id: agentId, call: callId, ...query });

    return Effect.map(asked, readNow);
  }

  messagesNewest(
    agentId: string,
    callId?: string,
    cut = false,
  ): Effect.Effect<AgentNewestAnswer | Failed, never, HttpClient.HttpClient> {
    return Effect.map(this.#newest(agentId, callId, undefined, cut), (answer) =>
      "failure" in answer || "status" in answer ? answer : UNANSWERED,
    );
  }

  messagesBefore(
    agentId: string,
    before: string,
    callId?: string,
    cut = false,
  ): Effect.Effect<AgentOlderAnswer | Failed, never, HttpClient.HttpClient> {
    return Effect.map(
      this.#newest(agentId, callId, before, cut),
      (answer): AgentOlderAnswer | Failed =>
        "failure" in answer
          ? answer
          : {
              messages: answer.messages,
              ...(answer.before === undefined ? undefined : { before: answer.before }),
            },
    );
  }

  #newest(agentId: string, callId?: string, before?: string, cut = false) {
    const page = {
      ...(before === undefined ? undefined : { before }),
      ...(cut ? { parts: TRANSCRIPT_PARTS_QUERY.CUT } : undefined),
    };

    return callId === undefined
      ? hostedCall(this.#hosted.messages.agentNewest, { id: agentId, ...page })
      : hostedCall(this.#hosted.messages.agentWorkerNewest, { id: agentId, call: callId, ...page });
  }

  agentPart(
    agentId: string,
    messageId: string,
    index: number,
    callId?: string,
  ): Effect.Effect<AgentPartView, never, HttpClient.HttpClient> {
    const part = { id: agentId, message: messageId, index: String(index) };

    return callId === undefined
      ? hostedCall(this.#hosted.messages.agentPart, part)
      : hostedCall(this.#hosted.messages.agentWorkerPart, { ...part, call: callId });
  }

  message(
    agentId: string,
    request: AgentMessageRequest,
  ): Effect.Effect<AgentMessageAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentMessageRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.messages.send,
      { params: { id: agentId }, body: admitted },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  attachmentUpload(
    request: AttachmentUploadRequest,
  ): Effect.Effect<AttachmentUploadAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(attachmentUploadRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.messages.attachmentUpload, admitted);
  }

  chatSend(
    agentId: string,
    request: AgentChatSendRequest,
  ): Effect.Effect<AgentChatSendAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentChatSendRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.messages.chatSend,
      { params: { id: agentId }, body: admitted },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  chatReact(
    agentId: string,
    messageId: string,
    request: ManagerChatReactRequest,
  ): Effect.Effect<ManagerChatReactAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(managerChatReactRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.messages.chatReact,
      { params: { id: agentId, message: messageId }, body: admitted },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  chatPin(
    agentId: string,
    messageId: string,
    request: ManagerChatPinRequest,
  ): Effect.Effect<ManagerChatPinAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(managerChatPinRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.messages.chatPin,
      { params: { id: agentId, message: messageId }, body: admitted },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  chatVersions(
    agentId: string,
    messageId: string,
  ): Effect.Effect<ManagerChatVersionsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.messages.chatVersions, { id: agentId, message: messageId });
  }

  chatSent(
    agentId: string,
    messageId: string,
  ): Effect.Effect<ChatSentAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.messages.chatSent, { id: agentId, message: messageId });
  }

  chatSuggest(
    agentId: string,
    threadRoot: string,
  ): Effect.Effect<ManagerChatSuggestAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.messages.chatSuggest,
      { params: { id: agentId, message: threadRoot }, body: {} },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  messagePreview(
    agentId: string,
    messageId: string,
    holder?: LinkedMessageKey,
  ): Effect.Effect<MessagePreviewAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.messages.preview, {
      id: agentId,
      message: messageId,
      ...(holder === undefined
        ? undefined
        : { holderAgent: holder.agentId, holder: holder.messageId }),
    });
  }

  chatEdit(
    agentId: string,
    messageId: string,
    request: ManagerChatEditRequest,
  ): Effect.Effect<ManagerChatEditAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(managerChatEditRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.messages.chatEdit,
      { params: { id: agentId, message: messageId }, body: admitted },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  chatThreadDelete(
    agentId: string,
    messageId: string,
    request: ManagerChatThreadDeleteRequest,
  ): Effect.Effect<ManagerChatThreadDeleteAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(managerChatThreadDeleteRequestSchema)(request),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.messages.chatThreadDelete,
      { params: { id: agentId, message: messageId }, body: admitted },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  changeQueue(
    agentId: string,
    change: AgentQueueChange,
  ): Effect.Effect<AgentQueueAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentQueueChangeSchema)(change));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.messages.queue,
      { params: { id: agentId }, body: admitted },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  choose(
    agentId: string,
    choice: ModelChoice,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(modelChoiceSchema)(choice));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body: admitted },
        { as: AGENT_CHOOSE_RENAMES },
      ),
      unansweredBare,
    );
  }

  rename(
    agentId: string,
    request: AgentRenameRequest,
    key?: string,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentRenameRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body: admitted },
        { as: AGENT_NOT_FOUND_RENAMES, ...keyed(key) },
      ),
      rowWritten,
    );
  }

  switchServers(
    agentId: string,
    request: AgentServersRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentServersRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body: admitted },
        { as: AGENT_NOT_FOUND_RENAMES },
      ),
      rowWritten,
    );
  }

  choosePermissionMode(
    agentId: string,
    request: AgentPermissionModeRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentPermissionModeRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body: admitted },
        { as: AGENT_NOT_FOUND_RENAMES },
      ),
      rowWritten,
    );
  }

  changeFace(
    agentId: string,
    request: AgentFaceRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentFaceRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body: admitted },
        { as: AGENT_NOT_FOUND_RENAMES },
      ),
      rowWritten,
    );
  }

  changeInstructions(
    agentId: string,
    request: AgentInstructionsRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentInstructionsRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body: admitted },
        { as: AGENT_NOT_FOUND_RENAMES },
      ),
      rowWritten,
    );
  }

  answerApproval(
    agentId: string,
    approvalId: string,
    request: ApprovalAnswerRequest,
  ): Effect.Effect<AgentApprovalAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(approvalAnswerRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.agents.answerApproval, {
        params: { id: agentId, approval: approvalId },
        body: admitted,
      }),
      unansweredBare,
    );
  }

  archive(
    agentId: string,
    request: AgentArchiveRequest,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body: { archived: request.archived } },
        { as: AGENT_ARCHIVE_RENAMES },
      ),
      unansweredBare,
    );
  }

  pin(
    agentId: string,
    request: AgentPinRequest,
    key?: string,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const body =
      request.position === undefined
        ? { pinned: request.pinned }
        : { pinned: request.pinned, position: request.position };

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body },
        { as: AGENT_NOT_FOUND_RENAMES, ...keyed(key) },
      ),
      rowWritten,
    );
  }

  markRead(
    agentId: string,
    readMark: ReadMark,
    key?: string,
    {
      unreadFrom,
      thread,
    }: { readonly unreadFrom?: string | undefined; readonly thread?: string | undefined } = {},
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    const body = {
      readMark,
      ...(unreadFrom === undefined ? undefined : { unreadFrom }),
      ...(thread === undefined ? undefined : { thread }),
    };

    return Effect.map(
      hostedCall(
        this.#hosted.agents.change,
        { params: { id: agentId }, body },
        { as: AGENT_NOT_FOUND_RENAMES, ...keyed(key) },
      ),
      rowWritten,
    );
  }

  remindThread(
    agentId: string,
    thread: string,
    reminder: InboxRemindRequest,
    key?: string,
  ): Effect.Effect<AgentRemindThreadView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.agents.remindThread,
        { params: { id: agentId, thread }, body: reminder },
        inboxWrite(HOSTED_DEADLINE.USUAL, key),
      ),
      writtenAlreadyKept,
    );
  }

  doneThread(
    agentId: string,
    thread: string,
    done: boolean,
    key?: string,
  ): Effect.Effect<AgentDoneThreadView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.agents.doneThread,
        { params: { id: agentId, thread }, body: { done } },
        inboxWrite(HOSTED_DEADLINE.USUAL, key),
      ),
      writtenAlreadyKept,
    );
  }

  followers(
    agentId: string,
  ): Effect.Effect<AgentFollowersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentFollowers.list, { id: agentId });
  }

  environment(
    agentId: string,
  ): Effect.Effect<AgentEnvironmentAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentEnvironment.list, { id: agentId });
  }

  members(agentId: string): Effect.Effect<ManagerMembersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.managerMembers.list, { id: agentId });
  }

  allowedServers(
    agentId: string,
  ): Effect.Effect<ManagerServersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.managerMembers.servers, { id: agentId });
  }

  allowServers(
    agentId: string,
    allowedServers: readonly string[],
  ): Effect.Effect<ManagerServersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.managerMembers.allowServers, {
      params: { id: agentId },
      body: { allowedServers },
    });
  }

  addMember(
    agentId: string,
    userId: string,
  ): Effect.Effect<ManagerMembersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.managerMembers.add, {
      params: { id: agentId },
      body: { userId },
    });
  }

  removeMember(
    agentId: string,
    userId: string,
  ): Effect.Effect<ManagerMembersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.managerMembers.remove, { id: agentId, userId });
  }

  makePrivate(
    agentId: string,
  ): Effect.Effect<ManagerMembersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.managerMembers.makePrivate, { id: agentId });
  }

  saveVariables(
    agentId: string,
    body: AgentVariablesSaveRequest,
  ): Effect.Effect<AgentEnvironmentAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentEnvironment.save, { params: { id: agentId }, body });
  }

  deleteVariable(
    agentId: string,
    name: string,
  ): Effect.Effect<AgentEnvironmentAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentEnvironment.delete, { id: agentId, name });
  }

  viewers(agentId: string): Effect.Effect<AgentViewersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentViewers.view, { id: agentId });
  }

  follow(
    agentId: string,
    following: boolean,
  ): Effect.Effect<AgentFollowersAnswerView, never, HttpClient.HttpClient> {
    const followers = this.#hosted.agentFollowers;

    return following
      ? hostedCall(followers.follow, { id: agentId })
      : hostedCall(followers.unfollow, { id: agentId });
  }

  setFollowerMachines(
    agentId: string,
    machines: boolean,
  ): Effect.Effect<AgentFollowersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentFollowers.setMachines, {
      params: { id: agentId },
      body: { machines },
    });
  }

  changeFollower(
    agentId: string,
    userId: string,
    following: boolean,
  ): Effect.Effect<AgentFollowersAnswerView, never, HttpClient.HttpClient> {
    const followers = this.#hosted.agentFollowers;

    return following
      ? hostedCall(followers.add, { params: { id: agentId }, body: { userId } })
      : hostedCall(followers.remove, { id: agentId, userId });
  }

  delete(agentId: string): Effect.Effect<AgentDeleteAnswerView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.delete, { id: agentId }, { as: AGENT_DELETE_RENAMES }),
      unansweredBare,
    );
  }

  stop(agentId: string): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.stop, { id: agentId }, { as: AGENT_NOT_FOUND_RENAMES }),
      unansweredBare,
    );
  }

  runAction(
    agentId: string,
    actionId: string,
  ): Effect.Effect<AgentRunActionAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.runAction, { id: agentId, action: actionId });
  }

  stopRunAction(
    agentId: string,
    actionId: string,
  ): Effect.Effect<AgentRunActionStopAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.stopRunAction, { id: agentId, action: actionId });
  }

  clear(agentId: string): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.clear, { id: agentId }, { as: AGENT_NOT_FOUND_RENAMES }),
      unansweredBare,
    );
  }

  boot(agentId: string): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.boot, { id: agentId }, { as: AGENT_NOT_FOUND_RENAMES }),
      unansweredBare,
    );
  }

  warm(
    agentId: string,
    hold?: AgentChatHold,
  ): Effect.Effect<AgentWarmAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.warm, { id: agentId, ...hold });
  }

  rewind(
    agentId: string,
    messageId: string,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.agents.rewind,
      { params: { id: agentId }, body: { messageId } },
      { as: AGENT_REWIND_RENAMES, deadline: HOSTED_DEADLINE.STEER },
    );
  }

  agent(agentId: string): Effect.Effect<AgentPageAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.read, { id: agentId });
  }

  pullRequest(
    agentId: string,
    number?: number,
  ): Effect.Effect<AgentPullRequestAnswerView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agentPullRequests.pullRequest, pullRequestRead(agentId, number), {
        as: AGENT_NOT_FOUND_RENAMES,
      }),
      unansweredBare,
    );
  }

  workspaceTools(
    agentId: string,
  ): Effect.Effect<AgentWorkspaceToolsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.workspaceTools, { id: agentId });
  }

  setDefaultMachine(
    agentId: string,
    machineId: string,
  ): Effect.Effect<AgentDefaultMachineAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.setDefaultMachine, {
      params: { id: agentId },
      body: { machineId },
    });
  }

  agentPicture(
    agentId: string,
    pictureId: string,
    callId?: string,
    playable: PlayableVideoType = PLAYABLE_VIDEO_TYPE.WEBM,
  ): Effect.Effect<AgentInboxAttachmentView, never, HttpClient.HttpClient> {
    return Effect.flatMap(
      this.#call.send({
        method: HTTP_METHOD.GET,
        path: agentPicturePath(agentId, pictureId, callId),
        headers: playableHeaders(playable),
      }),
      (answer): Effect.Effect<AgentInboxAttachmentView> => {
        if (!callAnswered(answer)) return Effect.succeed(unansweredCall(answer));

        if (!answer.response.ok) {
          return Effect.map(jsonOf(answer.response), (body) => servedRefusal(unparsedWire(body)));
        }

        return readInboxFile(answer.response);
      },
    );
  }

  githubImage(
    agentId: string,
    src: string,
  ): Effect.Effect<AgentGitHubImageView, never, HttpClient.HttpClient> {
    return servedGitHubImage(this.#call, agentGitHubImagePath(agentId, src));
  }

  inboxAttachment(
    itemId: string,
    attachmentId: string,
    playable: PlayableVideoType = PLAYABLE_VIDEO_TYPE.WEBM,
  ): Effect.Effect<AgentInboxAttachmentView, never, HttpClient.HttpClient> {
    return Effect.flatMap(
      this.#call.send({
        method: HTTP_METHOD.GET,
        path: inboxAttachmentPath(itemId, attachmentId),
        headers: playableHeaders(playable),
      }),
      (answer): Effect.Effect<AgentInboxAttachmentView> => {
        if (!callAnswered(answer)) return Effect.succeed(unansweredCall(answer));

        if (!answer.response.ok) {
          return Effect.map(jsonOf(answer.response), (body) => servedRefusal(unparsedWire(body)));
        }

        return readInboxFile(answer.response);
      },
    );
  }

  answerInbox(
    itemId: string,
    request: InboxAcknowledgeRequest,
    key?: string,
  ): Effect.Effect<AgentInboxAnsweredView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxAcknowledgeRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.inbox.answer,
        { params: { id: itemId }, body },
        inboxWrite(HOSTED_DEADLINE.STEER, key),
      ),
      writtenAlreadyKept,
    );
  }

  closeInbox(
    itemId: string,
    request: InboxCloseRequest,
    key?: string,
  ): Effect.Effect<AgentInboxAnsweredView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxCloseRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.inbox.close,
        { params: { id: itemId }, body },
        inboxWrite(HOSTED_DEADLINE.STEER, key),
      ),
      writtenAlreadyKept,
    );
  }

  handOffInbox(
    itemId: string,
    request: InboxHandOffRequest,
    key?: string,
  ): Effect.Effect<AgentInboxAnsweredView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxHandOffRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.inbox.handOff,
        { params: { id: itemId }, body },
        inboxWrite(HOSTED_DEADLINE.STEER, key),
      ),
      writtenAlreadyKept,
    );
  }

  takeBackInbox(
    itemId: string,
    request: InboxTakeBackRequest,
    key?: string,
  ): Effect.Effect<AgentInboxTakenBackView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxTakeBackRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(
        this.#hosted.inbox.takeBack,
        { params: { id: itemId }, body },
        inboxWrite(HOSTED_DEADLINE.STEER, key),
      ),
      writtenAlreadyKept,
    );
  }

  messageInbox(
    itemId: string,
    request: InboxMessageRequest,
  ): Effect.Effect<AgentInboxMessagedView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxMessageRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(
      this.#hosted.inbox.message,
      { params: { id: itemId }, body },
      { deadline: HOSTED_DEADLINE.STEER },
    );
  }

  startInboxThread(
    request: InboxStartRequest,
  ): Effect.Effect<AgentInboxMessagedView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxStartRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.inbox.start, body, { deadline: HOSTED_DEADLINE.STEER });
  }

  rankInboxNow(
    request: typeof inboxRankNowRequestSchema.Type,
  ): Effect.Effect<AgentInboxRankNowView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxRankNowRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.inbox.rankNow, body);
  }

  inboxItemHome(
    itemId: string,
  ): Effect.Effect<AgentInboxItemHomeView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.inbox.home, { id: itemId });
  }

  markInboxItemRead(
    itemId: string,
    key?: string,
  ): Effect.Effect<AgentInboxReadStateView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.inbox.markItemRead,
        { id: itemId },
        inboxWrite(HOSTED_DEADLINE.USUAL, key),
      ),
      writtenAlreadyKept,
    );
  }

  markInboxItemUnread(
    itemId: string,
    key?: string,
  ): Effect.Effect<AgentInboxReadStateView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.inbox.markItemUnread,
        { id: itemId },
        inboxWrite(HOSTED_DEADLINE.USUAL, key),
      ),
      writtenAlreadyKept,
    );
  }

  markInboxItemReadMark(
    itemId: string,
    request: InboxReadMarkRequest,
    key?: string,
  ): Effect.Effect<AgentInboxReadStateView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.inbox.markItemReadMark,
        { params: { id: itemId }, body: request },
        inboxWrite(HOSTED_DEADLINE.USUAL, key),
      ),
      writtenAlreadyKept,
    );
  }

  remindInboxItem(
    itemId: string,
    reminder: InboxItemRemindRequest,
    key?: string,
  ): Effect.Effect<AgentInboxReadStateView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(
        this.#hosted.inbox.remindItem,
        { params: { id: itemId }, body: reminder },
        inboxWrite(HOSTED_DEADLINE.USUAL, key),
      ),
      writtenAlreadyKept,
    );
  }

  markInboxRead(
    request: InboxReadAllRequest = {},
    key?: string,
  ): Effect.Effect<AgentInboxReadAllView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxReadAllRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.inbox.markAllRead, body, inboxWrite(HOSTED_DEADLINE.USUAL, key)),
      writtenAlreadyKept,
    );
  }
}
