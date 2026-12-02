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
import type { AgentFollowersAnswerView } from "./agent-followers-view.js";
import {
  AGENT_ARCHIVE_RENAMES,
  AGENT_CALL_FAILURE,
  AGENT_CHOOSE_RENAMES,
  AGENT_DELETE_RENAMES,
  AGENT_INBOX_WRITE_RENAMES,
  AGENT_NOT_FOUND_RENAMES,
  AGENT_RENAMES,
  AGENT_START_RENAMES,
  type AgentAgentAnswer,
  type AgentApprovalAnswerView,
  type AgentCallFailure,
  type AgentChatSendAnswerView,
  type AgentDefaultAnswer,
  type AgentDefaultMachineAnswerView,
  type AgentDeleteAnswerView,
  type AgentGitHubImageView,
  type AgentInboxAnsweredView,
  type AgentInboxAttachmentView,
  type AgentInboxItemHomeView,
  type AgentInboxMessagedView,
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
  type AgentTurnChangesAnswerView,
  type AgentWarmAnswerView,
  type AgentWorkspaceListParams,
  type AgentWorkspaceToolsAnswerView,
  type AllowedCommandsAnswerView,
  type AllowedCommandsWriteAnswerView,
  type ChaptersProviderAnswer,
  type ChatGptDeviceLoginParams,
  type ChatGptDevicePollAnswerView,
  type ChatGptDeviceStartAnswerView,
  type ChatGptDeviceStartParams,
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
  type ManagerChatReactAnswerView,
  type MemoriesAnswerView,
  type MemoryForgetParams,
  type MemorySaveAnswerView,
  type MemorySaveParams,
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
  type ReplyButtonAnswerView,
  type ReplyButtonParams,
  type ReplyButtonPressAnswerView,
  type ReplyButtonPressParams,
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
  type ViewChoiceWriteParams,
  type ViewChoiceWrittenView,
  type VoiceSessionAnswerView,
  type VoiceSessionParams,
} from "./agent-view.js";
import {
  AGENT_LIST_ARCHIVED,
  AGENT_LIST_QUERY,
  AGENT_WORKSPACE_QUERY,
  type AgentArchiveRequest,
  type AgentChatHold,
  type AgentChatSendRequest,
  type AgentFaceRequest,
  type AgentMessageRequest,
  type AgentNewestAnswer,
  type AgentOlderAnswer,
  type AgentPinRequest,
  type AgentQueueChange,
  type AgentRenameRequest,
  type AgentServersRequest,
  type AgentStartRequest,
  agentChatSendRequestSchema,
  agentFaceRequestSchema,
  agentMessageRequestSchema,
  agentQueueChangeSchema,
  agentRenameRequestSchema,
  agentServersRequestSchema,
  agentStartRequestOnWire,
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
  type InboxItemRemindRequest,
  type InboxMessageRequest,
  type InboxReadAllRequest,
  type InboxRemindRequest,
  type InboxStartRequest,
  type InboxTakeBackRequest,
  inboxAcknowledgeRequestSchema,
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
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import { TRANSCRIPT_NOW_QUERY, type TranscriptNowAnswer } from "./live-wire.js";
import type { MachineAskAnswerRequest } from "./machine-ask-wire.js";
import {
  type ManagerChatEditRequest,
  type ManagerChatReactRequest,
  managerChatEditRequestSchema,
  managerChatReactRequestSchema,
} from "./manager-chat-live.js";
import { type ManagerCreateRequest, managerCreateRequestSchema } from "./manager-wire.js";
import { MEMORY_QUERY } from "./memory-wire.js";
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
} from "./provider-key-wire.js";
import {
  pushDeviceNotifyRequestSchema,
  pushDeviceRegisterRequestSchema,
  pushDeviceStatusRequestSchema,
  pushDeviceUnregisterRequestSchema,
} from "./push-device-wire.js";
import type { ReadMark } from "./read-mark.js";
import type { RepositoryUnreached } from "./repository-reach-wire.js";
import { imageAnswerOf, servedGitHubImage, servedRefusal, unansweredCall } from "./served-bytes.js";
import { agentGitHubImagePath, agentPicturePath, inboxAttachmentPath } from "./service-paths.js";
import {
  HOSTED_API_ERROR,
  type HostedApiError,
  hostedErrorSchema,
  readServiceAnswer,
} from "./service-wire.js";
import {
  SOUND_CLIP_QUERY,
  soundAddRequestSchema,
  soundRenameRequestSchema,
} from "./sound-clip-wire.js";
import type { TaskAgentRefusal } from "./task-wire.js";
import { MP4_TYPE, PLAYABLE_VIDEO_TYPE, type PlayableVideoType } from "./video-signature.js";
import { voiceSessionRequestSchema } from "./voice-wire.js";

/**
 * agent-client.ts -- the window's side of a task's coding agents, as the host asks the service for them.
 *
 * Every call is the one account call, so the bearer is read fresh per
 * attempt and a 401 is renewed and retried once. Each call answers one of
 * the view's shapes rather than failing, because every caller does the same
 * thing with a failure: draws why, and offers to try again. The transcript
 * read and the two inbox reads, a task's and the account's, are the calls
 * the service holds open, for as long
 * as it waits on the agent's next message or the next change, so they
 * travel under a deadline of
 * their own that outlasts that hold; a Start travels under a longer one
 * still, since one from another agent copies its work first; every other
 * call keeps the account call's usual one.
 */

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

type Failed = {
  readonly failure: AgentCallFailure;
  readonly cause?: FailureFacts;
  readonly unreached?: RepositoryUnreached;
  readonly resetsAt?: number;
  readonly provider?: ModelProvider;
  readonly localAgentRefusal?: LocalAgentRefusal;
  readonly refusedDevice?: RefusedDevice;
  readonly billingRefusal?: BillingRefusal;
  readonly billingManager?: boolean;
};

/** The refusals a Start's contract declares, which are the ones a refusal beside a task it made may be read as. */
const START_DECLARED: ReadonlySet<string> = new Set(
  Object.keys(agentsContract.start["~orpc"].errorMap),
);

/** The field without which the others a refusal carries say nothing: why a device refused, before which device. */
const LEADING_FIELD: Readonly<Partial<Record<HostedApiError, string>>> = {
  [HOSTED_API_ERROR.LOCAL_AGENT_REFUSED]: "localAgentRefusal",
};

/**
 * A Start's refusal the service answered beside a task it made all the same
 * (`task-wire.ts`'s `taskStartAnswerSchema`), read as a refused Start is:
 * its failure as a Start spells it (`AGENT_START_RENAMES`), with the fields
 * it carries where the service said and this build reads them; unanswered
 * for a refusal a Start does not name.
 */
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

/**
 * A failure read as no answer as it always read, bare but for the facts of
 * what failed beneath it where it has them: a refusal a call reads as no
 * answer (its `as` renames it so) carries none of the fields it would carry
 * as its own failure, as the table that call read its refusals through
 * before handed none.
 */
function unansweredBare<Answer extends object>(answer: Answer): Answer {
  if (!("failure" in answer) || answer.failure !== AGENT_CALL_FAILURE.UNANSWERED) return answer;
  const bare = "cause" in answer ? { ...UNANSWERED, cause: answer.cause } : UNANSWERED;

  // SAFETY: a bare unanswered failure is a member of every answer a call here reads its refusals into.
  return bare as Answer;
}

/** The idempotency key a write taken once under it is asked under, where one is given. */
function keyed(key: string | undefined) {
  return key === undefined ? undefined : { idempotencyKey: key };
}

/** How a member's write on the inbox taken once under its idempotency key is asked: under `deadline`, and the key given where one is. */
function inboxWrite(deadline: HostedDeadline, key: string | undefined) {
  return { deadline, ...keyed(key) };
}

/** A keyed write the service took already under its key, as the host reads it: no answer, its cause that refusal (`keyed-write.ts`). */
const WRITTEN_ALREADY = {
  failure: AGENT_INBOX_WRITE_RENAMES[HOSTED_API_ERROR.ALREADY_WRITTEN],
  cause: { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: HOSTED_API_ERROR.ALREADY_WRITTEN },
} as const;

/**
 * A member's keyed write on the inbox, a key already written under read as
 * no answer whose cause is that refusal, as it always read. Note that the
 * cause is what tells the host the write landed and keeps what it drew
 * (`writeUntakenOf`), so the refusal is never renamed away, which would
 * drop it and take the write back. The trace it traveled under is not kept.
 */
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

/**
 * A write to an agent's row as the window always heard it: a key already
 * written under no answer whose cause is that refusal, which tells the host
 * the write landed (`writtenAlreadyKept`), and every other refusal but the
 * agent gone no answer, bare.
 */
function rowWritten<Answer extends object>(answer: Answer) {
  return unansweredBare(writtenAlreadyKept(answer));
}

/**
 * The types an inbox item's attachment is served under: a block's picture's or recording's, a recording's MP4 copy to a reader that plays MP4, or any a file an answer carried traveled as.
 * Note that a type this build does not know reads as a file of any other kind, whose chip saves its bytes, so a type a later build serves is never a failed read.
 */
const inboxFileTypeSchema = literalsReadingUnknown(
  [...Object.values(INBOX_FILE_TYPE), MP4_TYPE],
  INBOX_FILE_TYPE.OTHER,
);

/** The headers a byte read asks for the video it plays by: `video/mp4` for MP4, and none for the WebM a read answers by default. */
function playableHeaders(playable: PlayableVideoType): Record<string, string> | undefined {
  return playable === PLAYABLE_VIDEO_TYPE.MP4 ? { accept: MP4_TYPE } : undefined;
}

/** A served file's bytes in base64 under its type: a picture, a recording, or a file an inbox answer carried or a queued message holds, one of a type this build does not know as a file of any other kind. */
function readInboxFile(response: Response): Effect.Effect<AgentInboxAttachmentView> {
  return Effect.map(imageBodyOf(response, inboxFileTypeSchema), imageAnswerOf);
}

/** A transcript page read at once, or unanswered where the service said nothing of whether it would hold, as one too old to read at once does. */
function readNow(
  answer: (AgentMessagesAnswerView & { readonly holds?: boolean }) | Failed,
): TranscriptNowAnswer | Failed {
  if ("failure" in answer) return answer;

  return answer.holds === undefined ? UNANSWERED : { ...answer, holds: answer.holds };
}

/**
 * A request as the service reads it: checked as the service would check it,
 * so one it would refuse by shape never travels, and then encoded back into
 * the value the wire carries (a trimmed text trimmed); nothing where it is
 * refused.
 */
function wireRequestOf<Request, Encoded>(
  schema: Schema.Codec<Request, Encoded>,
  request: UnparsedWireValue,
): Encoded | undefined {
  const admitted = Result.getOrUndefined(readEither(schema)(request));

  if (admitted === undefined) return undefined;

  return Option.getOrUndefined(Schema.encodeOption(schema)(admitted));
}

/** The agent and, where the tab names one, the pull request of its repository a read is about, the number as its query spells it. */
function pullRequestRead(agentId: string, number: number | undefined) {
  return number === undefined ? { id: agentId } : { id: agentId, number: String(number) };
}

/**
 * The default a write left off the preferences snapshot, with the
 * transaction it committed in, or why there was none: its coding-agent part
 * as a choice reads, the settings parts beside it the settings client's to
 * read.
 */
function defaultOf(
  read: AccountPreferencesAnswerWire | Exclude<AgentDefaultAnswer, { readonly choice: unknown }>,
): AgentDefaultAnswer {
  if ("failure" in read) return read;
  const choice = Option.getOrUndefined(Schema.decodeUnknownOption(modelChoiceSchema)(read.agent));

  if (choice === undefined) return UNANSWERED;

  return read.txid === undefined ? { choice } : { choice, txid: read.txid };
}

const readChaptersPick = Schema.decodeUnknownOption(Schema.Literals(CHAPTERS_PICK_LIST));

/** The chapters provider as a write answered it, read off the model it kept, with the transaction it committed in; unanswered where the answer named none the window can read. */
function chaptersProviderAnswer(
  read: AccountPreferencesAnswerWire | Failed,
): ChaptersProviderAnswer {
  if ("failure" in read) return read;
  const kept = Option.getOrUndefined(readChaptersPick(read.chaptersModel));

  if (kept === undefined) return UNANSWERED;
  const provider = chaptersProviderOf(kept);

  return read.txid === undefined ? { provider } : { provider, txid: read.txid };
}

/**
 * The window's reads and writes of a task's coding agents: the models the
 * service offers and the account's default among them, a task's agents,
 * one started, one's transcript past a cursor, one messaged, one's model
 * and effort changed, one stopped, what one published, the task's inbox
 * of what its agents need of the developer, read past a cursor and
 * answered an item at a time, and what waits across the account's tasks.
 */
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

  /** The models a coding agent may run on, as the service offers them now. */
  models(): Effect.Effect<AgentModelsAnswer, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.models.list, undefined);
  }

  /** The account's hosts, as Settings lists them. */
  hosts(): Effect.Effect<HostsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.list, undefined);
  }

  /** How long ago the account's own devices last beat, and nothing else of them, failed past `MAC_PRESENCE.READ_TIMEOUT_MS`. */
  devicePresence(): Effect.Effect<DevicePresenceAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.presence, undefined, {
      deadline: HOSTED_DEADLINE.PRESENCE,
    });
  }

  /** The apps the account's own machines always allow agents to use, each machine's by its name. */
  machineAllowedApps(): Effect.Effect<MachineAllowedAppsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.allowedApps, undefined);
  }

  /** One app's icon as one of the account's own Macs drew it, by its bundle id, asked of one of them where the service keeps none fresh. */
  macAppIcon(app: string): Effect.Effect<MacAppIconAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.appIcon, { app });
  }

  /** A declared live read sealed for following, or polled where `poll` asks (`askLiveRead`). */
  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

  /** One of the account's hosts removed, its secret refused at once, answering the transaction it was removed in. */
  removeHost(id: string): Effect.Effect<HostDoneAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.remove, { id });
  }

  /** One of the account's machines changed from this device: each setting named, or an app taken back from those it always allows, answering the transaction it was written in. */
  changeMachine(
    change: MachineChangeParams,
  ): Effect.Effect<HostDoneAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.changeMachine, change);
  }

  /** One of the account's machines removed, as a host where it runs agents, answering the transaction it was removed in. */
  /** An ask one of the account's machines holds, answered from this device: the answer that stands, this one where it was the first. */
  answerMachineAsk(
    answer: MachineAskAnswerRequest,
  ): Effect.Effect<MachineAskAnsweredView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.answerMachineAsk, answer);
  }

  removeMachine(id: string): Effect.Effect<HostDoneAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.removeMachine, { id });
  }

  /** A box's pending pairing by the code its link named, as the approve screen shows it: the box and the address its start came from. */
  readHostPairing(code: string): Effect.Effect<HostPairingView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.readPairing, { code }, { as: HOST_PAIRING_RENAMES });
  }

  /** A box's pending pairing approved by its code, which makes the account's host at once; its box collects its secret on its next poll. */
  approveHostPairing(
    code: string,
  ): Effect.Effect<HostPairingApproveView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.approvePairing, { code }, { as: HOST_PAIRING_RENAMES });
  }

  /** A box's pending pairing denied by its code, so its box is answered denied. */
  denyHostPairing(code: string): Effect.Effect<HostPairingDenyView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.hosts.denyPairing, { code }, { as: HOST_PAIRING_RENAMES });
  }

  /** The account's default written on its own, answering it as kept with the transaction it committed in; a choice the service would refuse by shape is refused here without traveling at all. */
  writeDefault(
    choice: ModelChoice,
  ): Effect.Effect<AgentDefaultAnswer, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(agentDefaultWriteSchema)({ agent: choice }));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      hostedCall(this.#hosted.account.writePreferences, admitted, { as: AGENT_RENAMES }),
      defaultOf,
    );
  }

  /** Whose API key the account's chapters run on where it saved both, written on its own as the account's chapters model, its provider's model of Haiku's tier, answering it as kept with the transaction it committed in. */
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

  /** One memory forgotten for good, answering the workspace's memories as they then stand. */
  forgetMemory(
    params: MemoryForgetParams,
  ): Effect.Effect<MemoriesAnswerView, never, HttpClient.HttpClient> {
    // The workspace and the memory ride in the query, since a DELETE carries no body.
    return hostedCall(this.#hosted.account.forgetMemory, {
      query: {
        [MEMORY_QUERY.WORKSPACE_ID]: params.workspaceId,
        [MEMORY_QUERY.ID]: params.id,
        ...(params.managerId !== undefined && { [MEMORY_QUERY.MANAGER_ID]: params.managerId }),
      },
    });
  }

  /** A memory kept in the member's own words, or corrected in place where it names the memory it replaces, answering what the keep came to. */
  saveMemory(
    params: MemorySaveParams,
  ): Effect.Effect<MemorySaveAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.saveMemory, params);
  }

  /** The commands the account always allows its coding agents to run unasked, the earliest added first. */
  readAllowedCommands(): Effect.Effect<AllowedCommandsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.allowedCommands, undefined);
  }

  /** A command's first words added by hand to the account's always-allowed commands, answering the list as it then stands; a prefix the service would refuse by shape is refused here without traveling at all. */
  addAllowedCommand(
    prefix: CommandPrefix,
  ): Effect.Effect<AllowedCommandsWriteAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(allowedCommandAddRequestSchema)({ prefix }));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.addAllowedCommand, admitted);
  }

  /** One of the account's always-allowed commands, by its id, given first words typed by hand, answering the list as it then stands; words the service would refuse by shape are refused here without traveling at all. */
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

  /** One of the account's always-allowed commands removed by its id, answering the list as it then stands. */
  removeAllowedCommand(
    id: string,
  ): Effect.Effect<AllowedCommandsWriteAnswerView, never, HttpClient.HttpClient> {
    // The command rides in the query, since a DELETE carries no body.
    return hostedCall(this.#hosted.account.removeAllowedCommand, {
      query: { [ALLOWED_COMMAND_QUERY.ID]: id },
    });
  }

  /** One of the account's own sounds' clips, its bytes in base64, or null where it keeps no such sound. */
  readSound(
    params: SoundIdParams,
  ): Effect.Effect<SoundClipAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.sound, { [SOUND_CLIP_QUERY.ID]: params.id });
  }

  /** A sound added to the account's own under its name; a clip the service would refuse by shape never travels. */
  addSound(
    params: SoundAddParams,
  ): Effect.Effect<SoundAddAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(soundAddRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.addSound, admitted);
  }

  /** One of the account's sounds renamed; a name the service would refuse by shape never travels. */
  renameSound(
    params: SoundRenameParams,
  ): Effect.Effect<SoundStateView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(soundRenameRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.renameSound, admitted);
  }

  /** One of the account's sounds removed, with every choice of it; the sound rides in the query, since a DELETE carries no body. */
  removeSound(params: SoundIdParams): Effect.Effect<SoundStateView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.removeSound, {
      query: { [SOUND_CLIP_QUERY.ID]: params.id },
    });
  }

  /** Which of the account's sounds one of its two sounds plays, or none. */
  chooseSound(
    params: SoundChoiceParams,
  ): Effect.Effect<SoundChoiceAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.chooseSound, params);
  }

  /** One of the account's view choices kept, or forgotten with a null value. */
  writeViewChoice(
    params: ViewChoiceWriteParams,
  ): Effect.Effect<ViewChoiceWrittenView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.writeViewChoice, params);
  }

  /** The account's own provider keys, as hints and statuses. */
  readProviderKeys(): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.account.providerKeys, undefined);
  }

  /**
   * One key saved for its provider, answering the keys as they then stand
   * and, where the service kept nothing, why; a key the service would
   * refuse by shape is refused here without traveling at all.
   */
  saveProviderKey(
    params: ProviderKeySaveParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(providerKeySaveRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.saveProviderKey, admitted);
  }

  /** Codex's device-code login begun on the service: the code to enter, where, how often to ask again, and when it lapses. */
  startChatGptDeviceLogin(
    params: ChatGptDeviceStartParams,
  ): Effect.Effect<ChatGptDeviceStartAnswerView, never, HttpClient.HttpClient> {
    // Note that a start that replaces sends no body, as every desktop before adding did.
    return hostedCall(
      this.#hosted.account.startChatGptDeviceLogin,
      params?.add === true ? { add: true } : undefined,
    );
  }

  /** How a device-code login stands, the keys once it connected; a login id the service would refuse by shape never travels. */
  pollChatGptDeviceLogin(
    params: ChatGptDeviceLoginParams,
  ): Effect.Effect<ChatGptDevicePollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(chatGptDeviceLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.pollChatGptDeviceLogin, admitted);
  }

  /** A device-code login withdrawn, answering how it then stands; a login id the service would refuse by shape never travels. */
  cancelChatGptDeviceLogin(
    params: ChatGptDeviceLoginParams,
  ): Effect.Effect<ChatGptDevicePollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(chatGptDeviceLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.cancelChatGptDeviceLogin, admitted);
  }

  /** A Google AI plan's login through `agy`'s own login begun in a sandbox of the account's: the login to wait on. */
  startGeminiPlanLogin(
    params: GeminiPlanStartParams,
  ): Effect.Effect<GeminiPlanStartAnswerView, never, HttpClient.HttpClient> {
    // Note that a start that replaces the first sends no body, as every client before the plans' shared list did.
    if (params === undefined || Object.keys(params).length === 0) {
      return hostedCall(this.#hosted.account.startGeminiPlanLogin, undefined);
    }

    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginStartRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.startGeminiPlanLogin, admitted);
  }

  /** How a Google AI plan's login stands, the address to sign in at while it waits for the code, and the keys once it connected; a login id the service would refuse by shape never travels. */
  pollGeminiPlanLogin(
    params: GeminiPlanLoginParams,
  ): Effect.Effect<GeminiPlanPollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.pollGeminiPlanLogin, admitted);
  }

  /** The code Google showed handed to the login's `agy`, answering how the login then stands; a code the service would refuse by shape never travels. */
  sendGeminiPlanLoginCode(
    params: GeminiPlanCodeParams,
  ): Effect.Effect<GeminiPlanPollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginCodeRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.sendGeminiPlanLoginCode, admitted);
  }

  /** A Google AI plan's login withdrawn with its sandbox, answering how it then stands; a login id the service would refuse by shape never travels. */
  cancelGeminiPlanLogin(
    params: GeminiPlanLoginParams,
  ): Effect.Effect<GeminiPlanPollAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(geminiPlanLoginRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.cancelGeminiPlanLogin, admitted);
  }

  /**
   * A connected plan's default for the account's coding agents turned on or
   * off, answering the keys as they then stand; a request the service would
   * refuse by shape never travels.
   */
  setProviderKeyForAgents(
    params: ProviderKeyForAgentsParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(providerKeyForAgentsRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.setProviderKeyForAgents, admitted);
  }

  /** One of a ChatGPT plan's reset credits spent under the press's key, answering the keys as they then stand and how the spend went. */
  useResetCredit(
    params: ProviderKeyResetCreditParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(providerKeyResetCreditRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.useResetCredit, admitted);
  }

  /** A plan's usage checked again now, from its ⋯'s Refresh usage, answering the keys as they then stand. */
  refreshPlanUsage(
    params: PlanUsageRefreshParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(planUsageRefreshRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.refreshPlanUsage, admitted);
  }

  /** One of the account's subscriptions named, or its name cleared, answering the keys as they then stand; a request the service would refuse by shape never travels. */
  renameSubscription(
    params: SubscriptionLabelParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(subscriptionLabelRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.renameSubscription, admitted);
  }

  /** The account's subscriptions of a kind put in a new order, answering the keys as they then stand; a request the service would refuse by shape never travels. */
  reorderSubscriptions(
    params: SubscriptionOrderParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(subscriptionOrderRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.account.reorderSubscriptions, admitted);
  }

  /** One provider's key of the kind named, an API key where none is, removed, answering the keys as they then stand. */
  removeProviderKey(
    params: ProviderKeyRemoveParams,
  ): Effect.Effect<ProviderKeysAnswerView, never, HttpClient.HttpClient> {
    // The provider rides in the query, since a DELETE carries no body.
    return hostedCall(this.#hosted.account.removeProviderKey, {
      query: {
        [PROVIDER_KEY_QUERY.PROVIDER]: params.provider,
        ...(params.kind === undefined ? undefined : { [PROVIDER_KEY_QUERY.KIND]: params.kind }),
        ...(params.subscriptionId === undefined
          ? undefined
          : { [PROVIDER_KEY_QUERY.SUBSCRIPTION_ID]: params.subscriptionId }),
      },
    });
  }

  /** The phone the app runs on registered for pushes under the account; a registration the service would refuse by shape never travels. */
  registerPushDevice(
    params: PushDeviceRegisterParams,
  ): Effect.Effect<PushDeviceDoneAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceRegisterRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.register, admitted);
  }

  /** The phone unregistered from the account's pushes, as a sign-out does; a key the service would refuse by shape never travels. */
  unregisterPushDevice(
    params: PushDeviceKeyParams,
  ): Effect.Effect<PushDeviceDoneAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceUnregisterRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.unregister, admitted);
  }

  /** The phone's "Notify me" and how its pushes fared; not found where the account holds no such phone. */
  pushDeviceStatus(
    params: PushDeviceKeyParams,
  ): Effect.Effect<PushDeviceStatusAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceStatusRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.status, admitted);
  }

  /** The phone's "Notify me" set; not found where the account holds no such phone. */
  setPushDeviceNotify(
    params: PushDeviceNotifyParams,
  ): Effect.Effect<PushDeviceNotifyAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pushDeviceNotifyRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pushDevices.notify, admitted);
  }

  /** The phone's Live Activity push-to-start token registered; not found until the account holds the phone, and a token the service would refuse by shape never travels. */
  registerLiveActivityStartToken(
    params: LiveActivityTokenParams,
  ): Effect.Effect<LiveActivityTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(liveActivityTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.liveActivities.startToken, admitted);
  }

  /** The update token of the Live Activity standing on the phone registered; not found until the account holds the phone. */
  registerLiveActivityToken(
    params: LiveActivityTokenParams,
  ): Effect.Effect<LiveActivityTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(liveActivityTokenRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.liveActivities.activityToken, admitted);
  }

  /** The phone's Live Activity ended or dismissed on the phone, so the service drops its update token. */
  endLiveActivity(
    params: LiveActivityEndedParams,
  ): Effect.Effect<LiveActivityEndedAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(liveActivityEndedRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.liveActivities.ended, admitted);
  }

  /** Tells the service the member used this client just now, which holds their phone's pushes (`presence-wire.ts`); its answer is read by no one. */
  markActive(): Effect.Effect<void, never, HttpClient.HttpClient> {
    return Effect.asVoid(hostedCall(this.#hosted.account.active, undefined));
  }

  /** Tells the service the zone this device reads its clock in (`time-zone-wire.ts`): whether it was kept, so a zone not kept is named again. */
  writeTimeZone(timeZone: string): Effect.Effect<boolean, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.account.writeTimeZone, { timeZone }),
      (answer) => "done" in answer,
    );
  }

  /**
   * One dictated clip's words, under the held deadline, since the service
   * answers only once the model has heard the clip through; a clip the
   * service would refuse by shape is refused here without traveling at all.
   */
  transcribeDictation(
    params: DictationTranscribeParams,
  ): Effect.Effect<DictationTranscribeAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(dictationRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.dictation.transcribe, admitted, {
      deadline: HOSTED_DEADLINE.HELD,
    });
  }

  /**
   * A voice call into an agent opened on the member's own OpenAI key
   * (`voice-wire.ts`): the peer's SDP offer out, the call's id and GPT-Live's
   * SDP answer back, under the held deadline, since the service answers only
   * once OpenAI has made the session; an offer the service would refuse by
   * shape is refused here without traveling at all.
   */
  openVoiceSession(
    params: VoiceSessionParams,
  ): Effect.Effect<VoiceSessionAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(voiceSessionRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.voice.open, admitted, { deadline: HOSTED_DEADLINE.HELD });
  }

  /** The member's own GitHub token, as what tells it apart; never the token. */
  readGitHubToken(): Effect.Effect<GitHubTokenAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.githubToken.read, undefined);
  }

  /**
   * The member's GitHub token saved, answering it as it then stands and,
   * where the service kept nothing, why; a token the service would refuse
   * by shape is refused here without traveling at all.
   */
  saveGitHubToken(
    params: GitHubTokenSaveParams,
  ): Effect.Effect<GitHubTokenAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(githubTokenSaveRequestSchema)(params));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.githubToken.save, admitted);
  }

  /** The member's GitHub token removed, answering none. */
  removeGitHubToken(): Effect.Effect<GitHubTokenAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.githubToken.remove, undefined);
  }

  /** One task's agents with their status, in the order they were started, the archived ones among them, each flagged, where `includeArchived` asks. */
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

  /** A workspace's agents, newest started first, narrowed to one repository where one is named, to the words given where some are, the archived ones among them where `includeArchived` asks. */
  listWorkspace(
    params: AgentWorkspaceListParams,
  ): Effect.Effect<AgentListAnswer, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.listOfWorkspace, {
      [AGENT_WORKSPACE_QUERY.WORKSPACE_ID]: params.workspaceId,
      ...(params.repository === undefined
        ? undefined
        : { [AGENT_WORKSPACE_QUERY.REPOSITORY]: params.repository }),
      ...(params.words === undefined ? undefined : { [AGENT_WORKSPACE_QUERY.WORDS]: params.words }),
      ...(params.includeArchived === true
        ? { [AGENT_WORKSPACE_QUERY.ARCHIVED]: AGENT_LIST_ARCHIVED.INCLUDE }
        : undefined),
    });
  }

  /**
   * Starts an agent on the task under the request's own key, so a retry
   * carrying the same key answers the agent the first Start made; a request
   * the service would refuse by shape is refused here without traveling.
   */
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

  /**
   * Makes a Manager in the workspace the request names (`manager-wire.ts`),
   * under the request's own key, so a retry carrying the same key answers the
   * Manager the first made; a request the service would refuse by shape is
   * refused here without traveling.
   */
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

  /**
   * Starts an agent from the one named, continuing it or forking it at the
   * message the request's `from` names, in that agent's own place: its task,
   * or its workspace and repository where it has none. Keyed and refused as
   * `start` is; a request whose `from` names no agent is refused here.
   */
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

  /**
   * One agent's transcript past the cursor, or a worker's, read at once
   * rather than held, with whether the held read would have held on it: for
   * a reader following the transcript's live statements, which reads again
   * once they move. Where `cut` asks, its heavy parts come cut to their two
   * ends, which the reader fetches whole as it opens one (`agentPart`).
   */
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

  /**
   * One agent's transcript, or a worker's, read back from its end at once:
   * its newest page, with all the page past a cursor carries, the cursor
   * `messagesNow` follows on from with nothing written meanwhile missed, and
   * where the next older page is read below (`messagesBefore`); none where
   * nothing older stands. Where `cut` asks, its heavy parts come cut to
   * their two ends, as `messagesNow`'s do.
   */
  messagesNewest(
    agentId: string,
    callId?: string,
    cut = false,
  ): Effect.Effect<AgentNewestAnswer | Failed, never, HttpClient.HttpClient> {
    return Effect.map(
      this.#newest(agentId, callId, undefined, cut),
      // Note that a read naming no `before` is answered the newest page, which an older page alone is not.
      (answer) => ("failure" in answer || "status" in answer ? answer : UNANSWERED),
    );
  }

  /**
   * The page of an agent's transcript, or a worker's, below the oldest row
   * a reader holds, as `messagesNewest` or this answered `before`: its
   * messages, oldest first, and where the page older still is read below;
   * none where nothing older stands.
   */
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

  /** A transcript read back from its end, the agent's or its worker's, below `before` where it names one, its heavy parts cut where `cut` asks. */
  #newest(agentId: string, callId?: string, before?: string, cut = false) {
    const page = {
      ...(before === undefined ? undefined : { before }),
      ...(cut ? { parts: TRANSCRIPT_PARTS_QUERY.CUT } : undefined),
    };

    return callId === undefined
      ? hostedCall(this.#hosted.messages.agentNewest, { id: agentId, ...page })
      : hostedCall(this.#hosted.messages.agentWorkerNewest, { id: agentId, call: callId, ...page });
  }

  /**
   * One part of a message of an agent's transcript, or a worker's where
   * `callId` names the delegation call, whole: what a page carried cut. Not
   * found where the agent is not one the account reaches or no such part
   * stands; unanswered for anything else.
   */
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

  /**
   * Sends one agent a message under the key the window made for the send,
   * which a retry carries again, and answers the agent as it then stands,
   * which is running; a message the service would refuse by shape is
   * refused here without traveling.
   */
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

  /**
   * Sends a Manager's chat a person's message under the key the window made
   * for the send, which a retry carries again, and answers as a message is
   * answered, with the id the chat holds it under; a message the service
   * would refuse by shape is refused here without traveling.
   */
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

  /**
   * Gives a message of a Manager's chat the account's reaction, or takes it
   * off, as `reacted` asks, answering whether it changed what stood; a
   * reaction the service would refuse by shape is refused here without
   * traveling.
   */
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

  /**
   * Edits one of the account's own messages of a Manager's chat in place,
   * telling the Manager where the words changed, answering whether they
   * did; an edit the service would refuse by shape is refused here without
   * traveling.
   */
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

  /** Changes one agent's queue of messages waiting behind its turn, answering the queue as it then stands; a change the service would refuse by shape is refused here without traveling. */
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

  /** Changes one agent's model and effort for its next step, answering it as it then stands; a choice the service would refuse by shape is refused here without traveling. */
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

  /** Renames one agent, or clears its title with an empty one, under the idempotency key given where one is, answering it as it then stands; a title past the bound is refused here without traveling. */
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

  /** Switches one agent's MCP servers for its next turn on, the whole list of those off, answering it as it then stands; a list past the bound is refused here without traveling. */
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

  /** Changes one agent's permission mode, which reaches it from its next turn, answering it as it then stands; a mode the service would refuse by shape is refused here without traveling. */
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

  /** Changes a Manager's face, answering it as it then stands; a face the service would refuse by shape is refused here without traveling. */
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

  /** Answers one ask of an agent, answering how it then stands, or how it already stood where it no longer waited; an answer the service would refuse by shape is refused here without traveling. */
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

  /** Archives one agent, stopping a turn it still runs first, or brings it back, answering it as it then stands. */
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

  /** Pins one agent for the account alone, or unpins it, under the idempotency key given where one is, answering it as it then stands. */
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

  /** Moves the account's own read mark of a Manager's chat, or of its one thread `thread` names by its root message's id where it names one, back to just before the message `unreadFrom` names where it names one, under the idempotency key given where one is, answering the agent as it then stands. */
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

  /** The account's own reminder on one thread of a Manager's chat set as `reminder` says, for `until`, in epoch milliseconds, on its message `messageId` or on the thread as a whole, or cleared where `until` is null, whether it is read standing as it was, under the idempotency key given where one is: the thread and when it comes due; not found where the account reaches no such thread, or the thread no such message. */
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

  /** A Manager's followers, its owner first, or why they could not be read. */
  followers(
    agentId: string,
  ): Effect.Effect<AgentFollowersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentFollowers.list, { id: agentId });
  }

  /** The account follows a Manager, or stops, which its owner may not; answers its followers as they then stand, or why they are unchanged. */
  follow(
    agentId: string,
    following: boolean,
  ): Effect.Effect<AgentFollowersAnswerView, never, HttpClient.HttpClient> {
    const followers = this.#hosted.agentFollowers;

    return following
      ? hostedCall(followers.follow, { id: agentId })
      : hostedCall(followers.unfollow, { id: agentId });
  }

  /** The account's own switch on a Manager it follows: whether it may use the account's machines; answers as `follow` does. */
  setFollowerMachines(
    agentId: string,
    machines: boolean,
  ): Effect.Effect<AgentFollowersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agentFollowers.setMachines, {
      params: { id: agentId },
      body: { machines },
    });
  }

  /** Another member of a Manager's workspace added as a follower, their machines off, or taken away, which its owner may not be; answers as `follow` does. */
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

  /** Deletes one agent for good, a turn it still runs stopped first; that it was, or why not: gone already, or one still starting with no turn to stop yet. */
  delete(agentId: string): Effect.Effect<AgentDeleteAnswerView, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.delete, { id: agentId }, { as: AGENT_DELETE_RENAMES }),
      unansweredBare,
    );
  }

  /** Stops one agent, answering it as it then stands. */
  stop(agentId: string): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.stop, { id: agentId }, { as: AGENT_NOT_FOUND_RENAMES }),
      unansweredBare,
    );
  }

  /** Runs one of the agent's repository's run actions in its running sandbox, answering the shell that runs it. */
  runAction(
    agentId: string,
    actionId: string,
  ): Effect.Effect<AgentRunActionAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.runAction, { id: agentId, action: actionId });
  }

  /** Interrupts what a run action's shell runs, answering the agent's shells as they then stand. */
  stopRunAction(
    agentId: string,
    actionId: string,
  ): Effect.Effect<AgentRunActionStopAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.stopRunAction, { id: agentId, action: actionId });
  }

  /** Starts one agent's harness on a fresh session in the same agent, answering it as it then stands. */
  clear(agentId: string): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.clear, { id: agentId }, { as: AGENT_NOT_FOUND_RENAMES }),
      unansweredBare,
    );
  }

  /** Boots one agent's failed first launch again (`coder-host/boot.ts`). */
  boot(agentId: string): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return Effect.map(
      hostedCall(this.#hosted.agents.boot, { id: agentId }, { as: AGENT_NOT_FOUND_RENAMES }),
      unansweredBare,
    );
  }

  /** Keeps one agent warm for the next message, its chat's hold beaten while it is shown and let go as it is hidden (`agentWarmAnswerSchema`). */
  warm(
    agentId: string,
    hold?: AgentChatHold,
  ): Effect.Effect<AgentWarmAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.warm, { id: agentId, ...hold });
  }

  /** One button in an agent's reply as the window draws it, or why it is not drawn. */
  replyButton(
    params: ReplyButtonParams,
  ): Effect.Effect<ReplyButtonAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.readButton, {
      id: params.agentId,
      button: params.buttonId,
    });
  }

  /** One suggestion in an agent's reply sent from its draft as the member, run once: the button as its send then stands, or why the send was refused. */
  pressReplyButton(
    params: ReplyButtonPressParams,
  ): Effect.Effect<ReplyButtonPressAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.agents.pressButton,
      { params: { id: params.agentId, button: params.buttonId }, body: params.sent },
      { deadline: HOSTED_DEADLINE.START },
    );
  }

  /** Takes one agent back to just before one of the developer's lines, stopping it first where it still works, answering it as it then stands. */
  rewind(
    agentId: string,
    messageId: string,
    restoreFiles = false,
  ): Effect.Effect<AgentAgentAnswer, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.agents.rewind,
      {
        params: { id: agentId },
        body: { messageId, ...(restoreFiles ? { restoreFiles: true } : undefined) },
      },
      {
        as: AGENT_NOT_FOUND_RENAMES,
        // A rewind that puts the files back waits on the restore, two minutes on a Mac, past the steer's bound.
        deadline: restoreFiles ? HOSTED_DEADLINE.REWIND_FILES : HOSTED_DEADLINE.STEER,
      },
    );
  }

  /** One agent read whole as its own page by its id, on a task or with none. */
  agent(agentId: string): Effect.Effect<AgentPageAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.read, { id: agentId });
  }

  /** What one agent published: the branch it pushed and the pull request from it, as GitHub holds them now. */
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

  /** The files one of the agent's turns changed, the turn the developer's line named opened, as git tells them apart on the agent's machine. */
  turnChanges(
    agentId: string,
    messageId: string,
  ): Effect.Effect<AgentTurnChangesAnswerView, never, HttpClient.HttpClient> {
    // The diff runs on the agent's machine, a sandbox woken where it stopped, past the usual read's bound.
    return hostedCall(
      this.#hosted.agents.turnChanges,
      { id: agentId, messageId },
      { deadline: HOSTED_DEADLINE.TURN_CHANGES },
    );
  }

  /** Which of our own tools one agent is offered, and whether its `run_on_mac` would run now. */
  workspaceTools(
    agentId: string,
  ): Effect.Effect<AgentWorkspaceToolsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.workspaceTools, { id: agentId });
  }

  /** One agent's default machine set, where its terminal commands and computer use go when a call names none; answers its tools as they then stand. */
  setDefaultMachine(
    agentId: string,
    machineId: string,
  ): Effect.Effect<AgentDefaultMachineAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.agents.setDefaultMachine, {
      params: { id: agentId },
      body: { machineId },
    });
  }

  /**
   * One picture a tool answered an agent, or one of its workers where
   * `callId` names the delegation call, or one file of a message queued for
   * the agent, fetched under the account: its bytes in base64 under the media
   * type the service kept or the file travels as, as an inbox file is; not
   * found where the agent is not one the account reaches or it keeps no such
   * picture or file; unanswered for anything else.
   */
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

  /**
   * One image an agent's pull request's overview names, by the address
   * GitHub's rendering spelled, fetched under the account: its bytes in
   * base64 under the type GitHub served; not found where GitHub answers no
   * image the window draws; unanswered for anything else.
   */
  githubImage(
    agentId: string,
    src: string,
  ): Effect.Effect<AgentGitHubImageView, never, HttpClient.HttpClient> {
    return servedGitHubImage(this.#call, agentGitHubImagePath(agentId, src));
  }

  /**
   * One image of an inbox item, fetched under the account: its bytes in
   * base64 under the media type the service kept, where the service answered
   * with one of the types an image block's picture or an answer's file may be; not found where the item or
   * the attachment is not the account's; unanswered for anything else,
   * another media type included, so nothing the window draws is a type it
   * did not expect.
   */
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

  /**
   * Acknowledges one notice of the inbox, Got it, against the revision the
   * window drew, under the key the window made for the nod, which a retry
   * carries again; sent under the idempotency key given where one is. It
   * answers the item as it then stands with whether the nod was taken; a
   * nod the service would refuse by shape is refused here without
   * traveling.
   */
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

  /**
   * Closes one open item of the inbox without an answer, against the
   * revision the window drew, under the key the window made for the close,
   * which a retry carries again; sent under the idempotency key given where
   * one is. It answers the item as it then stands with whether the close
   * was taken, as an answer does.
   */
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

  /**
   * Takes back the account's own nod or close on one item, by the key it
   * went under, however long since, under the idempotency key given where
   * one is. It answers the item as it then stands with what came of it:
   * taken back, refused as told to its agent, or refused as moved on.
   */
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

  /**
   * A message of the account's on one item's thread, open or settled: the
   * item as it then stands, its thread with the message on it, where the
   * service wrote it and handed it to the agent; the refusals a message to
   * the agent answers with otherwise, since it reaches the agent as one.
   */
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

  /**
   * A thread the account starts with one agent, as a new mail is written:
   * the thread as it then stands, its first message on it, where the
   * service wrote it and handed it to the agent; the refusals a message to
   * the agent answers with otherwise, since it reaches the agent as one.
   */
  startInboxThread(
    request: InboxStartRequest,
  ): Effect.Effect<AgentInboxMessagedView, never, HttpClient.HttpClient> {
    const body = wireRequestOf(inboxStartRequestSchema, request);

    if (body === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.inbox.start, body, { deadline: HOSTED_DEADLINE.STEER });
  }

  /** Where one item stands, its agent, task, and workspace, as a link naming it by its id alone is opened; not found where the item is not one the account may read. */
  inboxItemHome(
    itemId: string,
  ): Effect.Effect<AgentInboxItemHomeView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.inbox.home, { id: itemId });
  }

  /**
   * One item marked read for the account, as opening it does: its id and
   * its read state; not found where the item is not one the account
   * reaches. Marking an item read that is read already changes nothing, so
   * the window may ask on every open. Sent under the idempotency key given
   * where one is.
   */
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

  /** One item marked unread for the account until it reads the item again, under the idempotency key given where one is: its id and its read state; not found where the item is not one the account reaches. */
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

  /** One item's reminder set for the account as `reminder` says, for `until`, in epoch milliseconds, on the message of its thread `messageId` or on the item as a whole, or canceled where `until` is null (the one that came due at `dueAt` alone, where it is named), whether it is read standing as it was, under the idempotency key given where one is: its id and its read state; not found where the item is not one the account reaches, or its thread holds no such message. */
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

  /**
   * Every item the account's Inbox lists marked read for it, open or
   * settled, in the one workspace the request names or in all of its
   * workspaces, under the idempotency key given where one is: how many were
   * unread. It clears the unread dots alone; an item still waiting on an
   * answer still waits.
   */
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
