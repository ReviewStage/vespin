import {
  keepIdentity,
  LEGACY_APP_WORD,
  literalsReadingLegacy,
  optionalReadingUnknown,
  TURN_STATUS,
  type TurnStatus,
} from "@repo/wire";
import {
  AGENT_BOUNDS,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_OWNER,
  type AGENT_PAYER,
  AGENT_STATUS,
  type AgentFailure,
  type AgentMachineKind,
  type AgentOwner,
  type AgentPage,
  type AgentRunsOnRequest,
  type AgentStatus,
  agentFailureSchema,
  agentRunsOnRequestSchema,
  agentStatusSchema,
  base64Bytes,
  CONTEXT_WINDOW,
  type ContextWindow,
  contextWindowSchema,
  disabledServersSchema,
  LISTED_AGENT_STATUS,
  type ListedAgent,
  type ListedAgentStatus,
  MANAGER_ROLE,
  MODEL_FALLBACK_REASON,
  type ModelFallback,
} from "@repo/wire/agents";
import { AGENT_ATTACHMENT_TYPE, type AgentAttachmentType } from "@repo/wire/media";
import { type AgentTranscriptMessage, turnRecordFields } from "@repo/wire/messages";
import type { AgentPullRequest } from "@repo/wire/pull-requests";
import { Schema as EffectSchema } from "effect";
import { deviceVmsUnavailableSchema } from "./device-agent-wire.js";

export {
  AGENT_ARCHIVER,
  AGENT_BOUNDS,
  AGENT_BRIEF,
  AGENT_CHAT,
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_LIST_KIND,
  AGENT_LIST_QUERY,
  AGENT_MILESTONE,
  AGENT_OWNER,
  AGENT_PAYER,
  AGENT_RUNTIME,
  AGENT_SOURCE,
  AGENT_WORKSPACE_QUERY,
  type AgentArchivedBy,
  type AgentArchiveRequest,
  type AgentArchiver,
  type AgentAttachment,
  type AgentBrief,
  type AgentChat,
  type AgentChatHold,
  type AgentCredentialSource,
  type AgentFaceRequest,
  type AgentKind,
  type AgentListed,
  type AgentListKind,
  type AgentMilestone,
  type AgentMilestoneKind,
  type AgentOrigin,
  type AgentOwner,
  type AgentPage,
  type AgentPinRequest,
  type AgentReadRequest,
  type AgentRenameRequest,
  type AgentRepository,
  type AgentRuntime,
  type AgentServersRequest,
  type AgentSource,
  type AgentStartFrom,
  type AgentStartRequest,
  type AgentSummary,
  type AgentThreadDoneAnswer,
  type AgentThreadDoneRequest,
  type AgentThreadRemindAnswer,
  type AgentTurn,
  type AgentTurnChangesAnswer,
  agentAnswerSchema,
  agentArchiveRequestSchema,
  agentArchiverSchema,
  agentAttachmentSchema,
  agentAttachmentsSchema,
  agentBackgroundRequestSchema,
  agentChatHoldSchema,
  agentCredentialSourceRequestSchema,
  agentCredentialSourceSchema,
  agentDeleteAnswerSchema,
  agentFaceRequestSchema,
  agentInstructionsRequestSchema,
  agentListAnswerSchema,
  agentListedSchema,
  agentMilestoneSchema,
  agentOriginSchema,
  agentPageAnswerSchema,
  agentPayerSchema,
  agentPersonalNameRequestSchema,
  agentPinRequestSchema,
  agentReadRequestSchema,
  agentRenameRequestSchema,
  agentRepositorySchema,
  agentRewindRequestSchema,
  agentServersRequestSchema,
  agentSourceSchema,
  agentStartRequestFields,
  agentStartRequestOnWire,
  agentStartRequestSchema,
  agentSummarySchema,
  agentThreadDoneAnswerSchema,
  agentThreadDoneRequestSchema,
  agentThreadRemindAnswerSchema,
  agentTurnChangesAnswerSchema,
  agentWarmAnswerSchema,
  agentWorkspaceListAnswerSchema,
  base64Bytes,
  base64Chars,
  CHECK_SUMMARY,
  type CheckSummary,
  FROM_MESSAGE_HOW,
  type FromMessage,
  type FromMessageSlackAuthor,
  fromMessageSchema,
  fromMessageSlackAuthorSchema,
  hasWordsOrFiles,
  inlineAttachmentsOf,
  isUploadedAttachment,
  isUploadedImageType,
  type ListedAgent,
  LOCAL_AGENT_REFUSAL,
  type LocalAgentRefusal,
  listedAgentSchema,
  localAgentRefusalSchema,
  MANAGER_ROLE,
  MAXIMUM_ATTACHMENTS_BODY_BYTES,
  MAXIMUM_START_BODY_BYTES,
  type ManagerChangeRequest,
  type ManagerNotice,
  type ManagerRole,
  type MessageAttachment,
  MODEL_FALLBACK_REASON,
  type ModelFallback,
  type ModelFallbackReason,
  managerChangeRequestSchema,
  managerInstructionsSchema,
  managerNoticeSchema,
  managerPersonalNameSchema,
  messageAttachmentsSchema,
  NATIVE_AGENT_RUNTIMES,
  type NativeAgentRuntime,
  type OriginRun,
  originRunSchema,
  PULL_REQUEST_STATE,
  type PullRequestState,
  startBranchSchema,
  startBrief,
  UPLOADED_ATTACHMENT_TYPES,
  type UploadedAttachment,
  type UploadedAttachmentType,
  uploadedMaxBytes,
} from "@repo/wire/agents";

export { AGENT_ATTACHMENT_TYPE, type AgentAttachmentType } from "@repo/wire/media";

export {
  AGENT_LAUNCH,
  AGENT_SENDER,
  type AgentChatSendRequest,
  type AgentContext,
  type AgentDelegationStart,
  type AgentLaunch,
  type AgentMessageReaction,
  type AgentMessageRequest,
  type AgentMessagesAnswer,
  type AgentNewestAnswer,
  type AgentOlderAnswer,
  type AgentPartAnswer,
  type AgentQueueChange,
  type AgentSender,
  type AgentStandingCall,
  type AgentSubagentStanding,
  type AgentSubagentTitle,
  type AgentSwitchReach,
  type AgentTranscriptMessage,
  type AgentUsage,
  type AttachmentUploadAnswer,
  type AttachmentUploadRequest,
  agentBeforeSchema,
  agentCallIdSchema,
  agentChatSendAnswerSchema,
  agentChatSendRequestSchema,
  agentCursorSchema,
  agentMessageAnswerSchema,
  agentMessageRequestSchema,
  agentMessagesAnswerSchema,
  agentNewestAnswerSchema,
  agentOlderAnswerSchema,
  agentPartAnswerSchema,
  agentQueueAnswerSchema,
  agentQueueChangeSchema,
  agentTranscriptMessageSchema,
  attachmentUploadAnswerSchema,
  attachmentUploadRequestSchema,
  type HostAsleep,
  type MessageComment,
  messageCommentSchema,
  PART_CUT_FIELD,
  type PartCut,
  type PartCutField,
  QUEUE_CHANGE,
  storedObjectSchema,
  TURN_ENDING,
  type TurnEnding,
  type TurnTokens,
  VOICE_SPEAKER,
  type VoiceSpeaker,
} from "@repo/wire/messages";

export {
  AGENT_AUTHOR,
  type AgentAuthor,
  type AgentChangedFile,
  type AgentChangesPeople,
  type AgentOverviewChecks,
  type AgentOverviewConversation,
  type AgentOverviewPullRequest,
  type AgentPullRequest,
  type AgentPullRequestAnswer,
  type AgentReviewOptions,
  agentChangesAnswerSchema,
  agentOverviewChecksAnswerSchema,
  agentOverviewConversationAnswerSchema,
  agentOverviewPullRequestAnswerSchema,
  agentPullRequestAnswerSchema,
  agentPullRequestSchema,
  agentReviewOptionsAnswerSchema,
  CHANGED_FILE_STATUS,
  CHANGES_BOUNDS,
  CHECK_STATE,
  type ChangedFileStatus,
  type CheckState,
  CONVERSATION_CURSOR_MAX_CHARS,
  CONVERSATION_ENTRY,
  CONVERSATION_PAGE,
  type ContentEdit,
  type ConversationEntry,
  type ConversationPage,
  type ConversationPaging,
  DEPLOYMENT_STATE,
  type DeploymentState,
  DIFF_SIDE,
  type DiffSide,
  EDIT_HISTORY_BOUNDS,
  type GitHubPerson,
  MERGE_STATE,
  type MergeState,
  OVERVIEW_BOUNDS,
  PATCH_OMITTED,
  type PendingReviewComment,
  type PullRequestCheck,
  type PullRequestDeployment,
  type PullRequestEditHistory,
  type PullRequestLabel,
  type PullRequestMerging,
  type PullRequestReviewer,
  type PullRequestReviewTeam,
  type PullRequestStackEntry,
  pullRequestEditHistoryAnswerSchema,
  REVIEW_DECISION,
  REVIEW_STATE,
  type ReactionGroup,
  type ReviewDecision,
  type ReviewState,
  type ReviewThread,
} from "@repo/wire/pull-requests";

export {
  AGENT_FAILURE,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentFailure,
  type AgentMachineKind,
  type AgentRunsOnRequest,
  type AgentStatus,
  agentFailureSchema,
  agentRunsOnRequestSchema,
  agentStatusSchema,
  CONTEXT_WINDOW,
  type ContextWindow,
  contextWindowSchema,
  disabledServersSchema,
  LISTED_AGENT_STATUS,
  type ListedAgentStatus,
};

export type AgentPayer = (typeof AGENT_PAYER)[keyof typeof AGENT_PAYER];

export const refusedDeviceSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  owner: EffectSchema.optionalKey(EffectSchema.String),
  vmsUnavailable: optionalReadingUnknown(deviceVmsUnavailableSchema),
});

export type RefusedDevice = typeof refusedDeviceSchema.Type;

export const DEVICE_BEAT = {
  EVERY_MS: 15_000,
  MISSED_BEATS: 4,
} as const;

export const MAC_PRESENCE = {
  FRESH_MS: DEVICE_BEAT.EVERY_MS * DEVICE_BEAT.MISSED_BEATS,
  POLL_MS: (DEVICE_BEAT.EVERY_MS * 4) / 3,
  READ_TIMEOUT_MS: 12_000,
} as const;

export const DEVICE_LEASE = {
  MS: 5 * 60 * 1_000,
} as const;

export const DEVICE_STANDING = {
  ONLINE: "online",
  OFFLINE: "offline",
  UNKNOWN: "unknown",
  CHECKING: "checking",
  SETTING_UP: "setting_up",
  SETUP_INTERRUPTED: "setup_interrupted",
  FAILED: "failed",
} as const;

export type DeviceStanding = (typeof DEVICE_STANDING)[keyof typeof DEVICE_STANDING];

const TURN_STATUS_WORDS: ReadonlySet<string> = new Set(Object.values(TURN_STATUS));

function isTurnStatus(word: string): word is TurnStatus {
  return TURN_STATUS_WORDS.has(word);
}

export function turnStatusOfWord(word: string): TurnStatus {
  return isTurnStatus(word) ? word : TURN_STATUS.RUNNING;
}

const AGENT_ATTACHMENT_TYPES: ReadonlySet<string> = new Set(Object.values(AGENT_ATTACHMENT_TYPE));

function isAgentAttachmentType(type: string): type is AgentAttachmentType {
  return AGENT_ATTACHMENT_TYPES.has(type);
}

export function agentAttachmentTypeOf(type: string): AgentAttachmentType {
  return isAgentAttachmentType(type) ? type : AGENT_ATTACHMENT_TYPE.OTHER;
}

export function isInlinedText(file: {
  readonly mediaType: string;
  readonly data: string;
}): boolean {
  return (
    file.mediaType === AGENT_ATTACHMENT_TYPE.TEXT &&
    base64Bytes(file.data) <= AGENT_BOUNDS.MAX_INLINED_TEXT_BYTES
  );
}

export function spellsText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;

  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);

    return true;
  } catch {
    return false;
  }
}

export const AGENT_LIST_ARCHIVED = {
  INCLUDE: "include",
} as const;

export interface AgentOwnerRead {
  readonly taskId: string | null;
  readonly runId: string | null;
  readonly runAutomationId: string | null;
}

export function agentOwnerOf(read: AgentOwnerRead): AgentOwner | undefined {
  if (read.taskId !== null) return { kind: AGENT_OWNER.TASK, taskId: read.taskId };

  if (read.runId !== null && read.runAutomationId !== null) {
    return { kind: AGENT_OWNER.RUN, automationId: read.runAutomationId, runId: read.runId };
  }

  return undefined;
}

type PullRequestAuthor = Pick<AgentPullRequest, "author" | "authorAvatarUrl" | "authorBot">;

export function pullRequestAuthorOf(pullRequest: PullRequestAuthor): PullRequestAuthor {
  const { author, authorAvatarUrl, authorBot } = pullRequest;

  return {
    ...(author === undefined ? undefined : { author }),
    ...(authorAvatarUrl === undefined ? undefined : { authorAvatarUrl }),
    ...(authorBot === undefined ? undefined : { authorBot }),
  };
}

export function agentWorksForPerson(
  agent: Pick<ListedAgent, "worksFor" | "startedBy">,
  userId: string,
): boolean {
  return agent.worksFor === undefined
    ? agent.startedBy?.userId === userId
    : agent.worksFor.includes(userId);
}

export function modelFallbackOf(agent: {
  readonly kind?: string | null | undefined;
  readonly model: string;
  readonly fallbackModel?: string | null | undefined;
}): ModelFallback | undefined {
  const { kind, model, fallbackModel } = agent;

  if (kind !== AGENT_KIND.MANAGER || fallbackModel == null || fallbackModel === model) {
    return undefined;
  }

  return { activeModel: fallbackModel, reason: MODEL_FALLBACK_REASON.MODEL_NOT_IN_PLAN };
}

export function closedToSome(agent: {
  readonly isPrivate?: boolean | undefined;
  readonly managerRole?: string | null | undefined;
}): boolean {
  return agent.isPrivate === true || agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;
}

export function listedAgentOfPage(page: AgentPage): ListedAgent {
  const {
    automationId,
    origin: _origin,
    branch: _branch,
    repositoryBranches: repositories,
    instructions: _instructions,
    ...rest
  } = page;

  return {
    ...rest,
    ...(closedToSome(rest) ? { isPrivate: true } : undefined),
    ...(repositories === undefined ? undefined : { repositories }),
    ...(automationId === null ? undefined : { automationId }),
  };
}

export const AGENT_DELEGATE_TOOL = "delegate";

export const AGENT_MESSAGE_TOOL = "message_agent";

export const AGENT_MESSAGE_LEAD = "Message";

export function agentMessageReplyLine(agentId: string): string {
  return `Reply with ${AGENT_MESSAGE_TOOL}({ agentId: "${agentId}", text }).`;
}

const AGENT_MESSAGE_HEAD = new RegExp(`^${AGENT_MESSAGE_LEAD} · .+ to you:$`, "u");

const AGENT_MESSAGE_REPLY = new RegExp(
  `^Reply with ${AGENT_MESSAGE_TOOL}\\(\\{ agentId: "[0-9a-f-]+", text \\}\\)\\.$`,
  "u",
);

export function agentMessageWords(text: string): string | undefined {
  const [head, ...rest] = text.split("\n\n");

  if (head === undefined || !AGENT_MESSAGE_HEAD.test(head)) return undefined;
  const last = rest.at(-1);
  const words = last !== undefined && AGENT_MESSAGE_REPLY.test(last) ? rest.slice(0, -1) : rest;

  return words.join("\n\n").trim();
}

export function agentMessageOneWay(text: string): boolean {
  const [head, ...rest] = text.split("\n\n");

  return (
    head !== undefined &&
    AGENT_MESSAGE_HEAD.test(head) &&
    !AGENT_MESSAGE_REPLY.test(rest.at(-1) ?? "")
  );
}

export const AGENT_TODOS_TOOL = "write_todos";

export const AGENT_TODO_STATUS = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  DONE: "done",
} as const;

export type AgentTodoStatus = (typeof AGENT_TODO_STATUS)[keyof typeof AGENT_TODO_STATUS];

export const agentTodosInputSchema = EffectSchema.Struct({
  todos: EffectSchema.Array(
    EffectSchema.Struct({
      content: EffectSchema.String.check(
        EffectSchema.isNonEmpty(),
        EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TODO_CHARS),
      ),
      status: EffectSchema.Literals(Object.values(AGENT_TODO_STATUS)),
    }),
  ).check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TODOS)),
});

export type AgentTodos = typeof agentTodosInputSchema.Type;

const turnRecordSchema = EffectSchema.Struct(turnRecordFields);

export type TurnRecord = typeof turnRecordSchema.Type;

export const MESSAGE_SENDER = {
  MEMBER: "member",
  APP: "app",
  AUTOMATION: "automation",
  GITHUB: "github",
  SLACK: "slack",
  AGENT: "agent",
} as const;

export type MessageSender = (typeof MESSAGE_SENDER)[keyof typeof MESSAGE_SENDER];

export const messageSenderSchema = literalsReadingLegacy(
  Object.values(MESSAGE_SENDER),
  LEGACY_APP_WORD,
  MESSAGE_SENDER.APP,
);

export const TRANSCRIPT_PARTS_QUERY = { PARTS: "parts", CUT: "cut" } as const;

export const AGENT_CURSOR_START = "0:0";

export function movedLater(held: AgentTranscriptMessage, again: AgentTranscriptMessage): boolean {
  return held.seq !== undefined && again.seq !== undefined && again.seq > held.seq;
}

export function applyMessagesPage(
  held: readonly AgentTranscriptMessage[],
  page: readonly AgentTranscriptMessage[],
): readonly AgentTranscriptMessage[] {
  if (page.length === 0) return held;
  const heard = new Map(page.map((message) => [message.id, message]));

  const stayed = held.filter((message) => {
    const again = heard.get(message.id);

    return again === undefined || !movedLater(message, again);
  });

  const joined = stayed.map((message) => {
    const again = heard.get(message.id);

    return again === undefined ? message : keepIdentity(message, again);
  });

  const known = new Set(stayed.map((message) => message.id));
  const appended = page.filter((message) => !known.has(message.id));

  const unchanged =
    appended.length === 0 && joined.every((message, index) => message === held[index]);

  return unchanged ? held : [...joined, ...appended];
}
