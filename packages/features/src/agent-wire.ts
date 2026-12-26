import {
  arrayReadingKnown,
  COMMENT_LINE_BOUNDS,
  itemKind,
  keepIdentity,
  LEGACY_APP_WORD,
  literalsReadingLegacy,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  nullWhereAbsent,
  optionalReadingUnknown,
  TURN_ORIGIN,
  TURN_STATUS,
  type TurnStatus,
  WireValueSchema,
} from "@repo/wire";
import {
  AGENT_BOUNDS,
  AGENT_FAILURE,
  AGENT_MACHINE,
  AGENT_OWNER,
  AGENT_PAYER,
  AGENT_STATUS,
  type AgentFailure,
  type AgentMachineKind,
  type AgentOwner,
  type AgentRunsOnRequest,
  type AgentStartFrom,
  type AgentStatus,
  agentAttachmentSchema,
  agentCredentialSourceSchema,
  agentFailureSchema,
  agentRunsOnRequestSchema,
  agentStartRequestFields,
  agentStatusSchema,
  agentSummarySchema,
  base64Bytes,
  CONTEXT_WINDOW,
  type ContextWindow,
  contextWindowSchema,
  disabledServersSchema,
  hasWordsOrFiles,
  MANAGER_ROLE,
  messageAttachmentsSchema,
  messageWordsSchema,
  startBrief,
  uploadedAttachmentTypeSchema,
  uploadedByteCountSchema,
  withinAttachmentBounds,
  withinUploadedTypeBytes,
} from "@repo/wire/agents";
import { readEither, verbatimJsonSchema, wireKeys } from "@repo/wire/effect";
import { AGENT_ATTACHMENT_TYPE, type AgentAttachmentType } from "@repo/wire/media";
import {
  type AgentPullRequest,
  CHANGES_BOUNDS,
  changedFileSchema,
  REVIEW_STATE,
} from "@repo/wire/pull-requests";
import { Schema as EffectSchema, Result } from "effect";
import { permissionModeAppliesSchema } from "./agent-approval-wire.js";
import { agentBootSchema } from "./agent-boot.js";
import { AGENT_QUEUE_BOUNDS, agentQueueSchema } from "./agent-queue-wire.js";
import { composerDraftClearSchema } from "./composer-draft-clear.js";
import {
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_UNSTARTED,
  deviceVmsUnavailableSchema,
} from "./device-agent-wire.js";
import { managerFacePickSchema, managerFaceSchema } from "./manager-face.js";
import { pinPositionSchema } from "./pin-order.js";
import { readMarkSchema } from "./read-mark.js";
import { chosenIdSchema, countedNumber, memberRefSchema, wireUuidSchema } from "./service-wire.js";
import { trimmedText } from "./text-schema.js";
import { TRIGGER_PROVIDER } from "./trigger-catalog.js";
import { TurnFilesSummarySchema } from "./turn-files-wire.js";
import { writeViaSchema } from "./write-via.js";

export {
  AGENT_ARCHIVER,
  AGENT_BOUNDS,
  AGENT_BRIEF,
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_OWNER,
  AGENT_PAYER,
  AGENT_RUNTIME,
  AGENT_SOURCE,
  type AgentArchivedBy,
  type AgentArchiver,
  type AgentAttachment,
  type AgentBrief,
  type AgentCredentialSource,
  type AgentKind,
  type AgentOwner,
  type AgentRuntime,
  type AgentSource,
  type AgentStartFrom,
  type AgentSummary,
  type AgentTurn,
  agentArchiverSchema,
  agentAttachmentSchema,
  agentCredentialSourceSchema,
  agentSourceSchema,
  agentStartRequestFields,
  agentSummarySchema,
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
  LOCAL_AGENT_REFUSAL,
  type LocalAgentRefusal,
  localAgentRefusalSchema,
  MANAGER_ROLE,
  MAXIMUM_ATTACHMENTS_BODY_BYTES,
  MAXIMUM_START_BODY_BYTES,
  type ManagerNotice,
  type ManagerRole,
  type MessageAttachment,
  managerNoticeSchema,
  messageAttachmentsSchema,
  NATIVE_AGENT_RUNTIMES,
  type NativeAgentRuntime,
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
};

export type AgentPayer = (typeof AGENT_PAYER)[keyof typeof AGENT_PAYER];

export const agentPayerSchema = literalsReadingLegacy(
  Object.values(AGENT_PAYER),
  LEGACY_APP_WORD,
  AGENT_PAYER.APP,
);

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

export const attachmentUploadRequestSchema = EffectSchema.Struct({
  mediaType: uploadedAttachmentTypeSchema,
  byteCount: uploadedByteCountSchema,
}).check(withinUploadedTypeBytes);

export type AttachmentUploadRequest = typeof attachmentUploadRequestSchema.Type;

export const attachmentUploadAnswerSchema = EffectSchema.Struct({
  upload: EffectSchema.String,
  url: EffectSchema.String,
  headers: EffectSchema.Record(EffectSchema.String, EffectSchema.String),
});

export type AttachmentUploadAnswer = typeof attachmentUploadAnswerSchema.Type;

export const agentAttachmentsSchema = EffectSchema.Array(agentAttachmentSchema).check(
  ...withinAttachmentBounds,
);

const startBranchAfresh = EffectSchema.makeFilter(
  ({ from, branch }: { readonly from?: AgentStartFrom; readonly branch?: string }) =>
    from === undefined || branch === undefined,
);

const agentStartRequestValueSchema = EffectSchema.Struct(agentStartRequestFields).check(
  startBrief,
  startBranchAfresh,
);

export const agentStartRequestSchema = EffectSchema.Struct(agentStartRequestFields)
  .pipe(wireKeys({ prompt: "task" }))
  .check(startBrief, startBranchAfresh);

export type AgentStartRequest = typeof agentStartRequestSchema.Type;

export const agentStartRequestOnWire = (request: AgentStartRequest) =>
  Result.flatMap(
    readEither(agentStartRequestValueSchema)(request),
    EffectSchema.encodeUnknownResult(agentStartRequestSchema),
  );

export const VOICE_SPEAKER = {
  CALLER: "caller",
  VOICE: "voice",
} as const;

export type VoiceSpeaker = (typeof VOICE_SPEAKER)[keyof typeof VOICE_SPEAKER];

export const VOICE_LINE_BOUNDS = {
  TEXT_CHARS: 8_000,
  LINES: 200,
} as const;

const spokenFields = {
  channel: EffectSchema.optionalKey(EffectSchema.Literal(MESSAGE_CHANNEL.VOICE)),
  delegationId: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS)),
  lines: EffectSchema.optionalKey(
    EffectSchema.Array(wireUuidSchema).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(VOICE_LINE_BOUNDS.LINES),
    ),
  ),
};

const spokenFilter = EffectSchema.makeFilter(
  ({
    channel,
    delegationId,
    lines,
  }: {
    channel?: unknown;
    delegationId?: unknown;
    lines?: unknown;
  }) =>
    (delegationId === undefined || channel === MESSAGE_CHANNEL.VOICE) &&
    (lines === undefined || delegationId !== undefined),
);

export const agentVoiceLineRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  callId: wireUuidSchema,
  speaker: EffectSchema.Literals(Object.values(VOICE_SPEAKER)),
  text: trimmedText(VOICE_LINE_BOUNDS.TEXT_CHARS),
});

export const agentVoiceLineAnswerSchema = EffectSchema.Struct({
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export const messageCommentSchema = EffectSchema.Struct({
  title: EffectSchema.String.check(EffectSchema.isMaxLength(COMMENT_LINE_BOUNDS.TITLE_CHARS)),
  words: trimmedText(COMMENT_LINE_BOUNDS.WORDS_CHARS),
});

export type MessageComment = typeof messageCommentSchema.Type;

export const agentMessageRequestSchema = EffectSchema.Struct({
  text: messageWordsSchema,
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  retry: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  comment: EffectSchema.optionalKey(messageCommentSchema),
  clearsDraft: EffectSchema.optionalKey(composerDraftClearSchema),
  ...spokenFields,
}).check(
  EffectSchema.makeFilter(({ text, attachments }) => hasWordsOrFiles(text, attachments)),
  spokenFilter,
);

export type AgentMessageRequest = typeof agentMessageRequestSchema.Type;

export const agentChatSendRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  text: messageWordsSchema,
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  retry: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  threadRoot: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS)),
  broadcast: EffectSchema.optionalKey(EffectSchema.Boolean),
  showLinked: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  clearsDraft: EffectSchema.optionalKey(composerDraftClearSchema),
}).check(
  EffectSchema.makeFilter(
    ({ id, text, clientKey, attachments }) =>
      hasWordsOrFiles(text, attachments) && (id === undefined || id === clientKey),
  ),
);

export type AgentChatSendRequest = typeof agentChatSendRequestSchema.Type;

export const QUEUE_CHANGE = {
  ADD: "add",
  EDIT: "edit",
  HOLD: "hold",
  DELETE: "delete",
  STEER: "steer",
  REORDER: "reorder",
  RESUME: "resume",
} as const;

const queuedMessageIdSchema = wireUuidSchema;

export const agentQueueChangeSchema = EffectSchema.Union([
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.ADD),
    id: queuedMessageIdSchema,
    text: messageWordsSchema,
    attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
    clearsDraft: EffectSchema.optionalKey(composerDraftClearSchema),
    ...spokenFields,
  }).check(
    EffectSchema.makeFilter(({ text, attachments }) => hasWordsOrFiles(text, attachments)),
    spokenFilter,
  ),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.EDIT),
    messageId: queuedMessageIdSchema,
    text: messageWordsSchema,
    attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  }).check(EffectSchema.makeFilter(({ text, attachments }) => hasWordsOrFiles(text, attachments))),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.DELETE),
    messageId: queuedMessageIdSchema,
  }),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.STEER),
    messageId: queuedMessageIdSchema,
    text: EffectSchema.optionalKey(messageWordsSchema),
    attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  }).check(
    EffectSchema.makeFilter(({ text, attachments }) =>
      text === undefined ? attachments === undefined : hasWordsOrFiles(text, attachments),
    ),
  ),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.HOLD),
    messageId: queuedMessageIdSchema,
    held: EffectSchema.Boolean,
  }),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.REORDER),
    order: EffectSchema.Array(queuedMessageIdSchema).check(
      EffectSchema.isMaxLength(AGENT_QUEUE_BOUNDS.MAX_MESSAGES),
    ),
  }),
  EffectSchema.Struct({ change: EffectSchema.Literal(QUEUE_CHANGE.RESUME) }),
]);

export type AgentQueueChange = typeof agentQueueChangeSchema.Type;

export const agentQueueAnswerSchema = EffectSchema.Struct({ queue: agentQueueSchema });

export const agentRewindRequestSchema = EffectSchema.Struct({
  messageId: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  restoreFiles: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export const agentRenameRequestSchema = EffectSchema.Struct({
  title: EffectSchema.Trim.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TITLE_CHARS)),
});

export type AgentRenameRequest = typeof agentRenameRequestSchema.Type;

export const managerInstructionsSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS),
);

export const agentInstructionsRequestSchema = EffectSchema.Struct({
  instructions: managerInstructionsSchema,
});

export const agentCredentialSourceRequestSchema = EffectSchema.Struct({
  credentialSource: agentCredentialSourceSchema,
});

export const managerChangeRequestSchema = EffectSchema.Union([
  agentInstructionsRequestSchema,
  agentCredentialSourceRequestSchema,
]);

export type ManagerChangeRequest = typeof managerChangeRequestSchema.Type;

export const agentFaceRequestSchema = EffectSchema.Struct({ face: managerFacePickSchema });

export type AgentFaceRequest = typeof agentFaceRequestSchema.Type;

export const agentArchiveRequestSchema = EffectSchema.Struct({
  archived: EffectSchema.Boolean,
  reason: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS)),
}).check(EffectSchema.makeFilter(({ archived, reason }) => archived || reason === undefined));

export type AgentArchiveRequest = typeof agentArchiveRequestSchema.Type;

export const agentPinRequestSchema = EffectSchema.Struct({
  pinned: EffectSchema.Boolean,
  position: EffectSchema.optionalKey(pinPositionSchema),
}).check(
  EffectSchema.makeFilter(
    (request: { pinned: boolean; position?: string }) =>
      request.position === undefined || request.pinned,
  ),
);

export type AgentPinRequest = typeof agentPinRequestSchema.Type;

export const agentReadRequestSchema = EffectSchema.Struct({
  readMark: readMarkSchema,
  unreadFrom: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentReadRequest = typeof agentReadRequestSchema.Type;

export const agentServersRequestSchema = EffectSchema.Struct({
  disabledServers: disabledServersSchema,
});

export type AgentServersRequest = typeof agentServersRequestSchema.Type;

export const AGENT_LIST_QUERY = {
  ARCHIVED: "archived",
} as const;

export const AGENT_WORKSPACE_QUERY = {
  WORKSPACE_ID: "workspaceId",
  REPOSITORY: "repository",
  WORDS: "words",
  ARCHIVED: AGENT_LIST_QUERY.ARCHIVED,
  KIND: "kind",
  STARTED_BY: "startedBy",
  TASK_STATUS: "taskStatus",
  PULL_REQUEST_REPOSITORY: "pullRequestRepository",
  PULL_REQUEST_NUMBER: "pullRequestNumber",
  OFFSET: "offset",
} as const;

export const AGENT_LIST_KIND = {
  MANAGER: "manager",
  CODER: "coder",
} as const;

export type AgentListKind = (typeof AGENT_LIST_KIND)[keyof typeof AGENT_LIST_KIND];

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

const agentTxidSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[0-9]+$/u));

export const agentThreadRemindAnswerSchema = EffectSchema.Struct({
  thread: EffectSchema.NonEmptyString,
  remindAt: EffectSchema.NullOr(countedNumber),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export type AgentThreadRemindAnswer = typeof agentThreadRemindAnswerSchema.Type;

export const agentThreadDoneRequestSchema = EffectSchema.Struct({ done: EffectSchema.Boolean });

export type AgentThreadDoneRequest = typeof agentThreadDoneRequestSchema.Type;

export const agentThreadDoneAnswerSchema = EffectSchema.Struct({
  thread: EffectSchema.NonEmptyString,
  doneThrough: EffectSchema.NullOr(countedNumber),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export type AgentThreadDoneAnswer = typeof agentThreadDoneAnswerSchema.Type;

export const agentAnswerSchema = EffectSchema.Struct({
  agent: agentSummarySchema,
  txid: EffectSchema.optionalKey(agentTxidSchema),
  permissionModeApplies: optionalReadingUnknown(permissionModeAppliesSchema),
});

export const agentMessageAnswerSchema = EffectSchema.Struct({
  agent: agentSummarySchema,
  txid: EffectSchema.optionalKey(EffectSchema.String),
  queued: EffectSchema.optionalKey(agentQueueSchema),
});

export const agentChatSendAnswerSchema = EffectSchema.Struct({
  ...agentMessageAnswerSchema.fields,
  messageId: EffectSchema.String,
});

export const AGENT_CHAT = {
  SHOWN: "shown",
  HIDDEN: "hidden",
} as const;

export type AgentChat = (typeof AGENT_CHAT)[keyof typeof AGENT_CHAT];

const AGENT_CHAT_HOLDER_MAX_CHARS = 64;

export const agentChatHoldSchema = EffectSchema.Struct({
  chat: EffectSchema.Literals(Object.values(AGENT_CHAT)),
  holder: EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(AGENT_CHAT_HOLDER_MAX_CHARS)),
});

export type AgentChatHold = typeof agentChatHoldSchema.Type;

export const agentWarmAnswerSchema = EffectSchema.Struct({
  warm: EffectSchema.Literal(true),
});

export const agentDeleteAnswerSchema = EffectSchema.Struct({
  deleted: EffectSchema.Literal(true),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export const agentOriginSchema = EffectSchema.Struct({
  prompt: EffectSchema.String,
  subject: EffectSchema.optionalKey(
    EffectSchema.Struct({
      number: countedNumber,
      title: EffectSchema.optionalKey(EffectSchema.String),
      url: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  issue: optionalReadingUnknown(
    EffectSchema.Struct({
      provider: itemKind(EffectSchema.Literals(Object.values(TRIGGER_PROVIDER))),
      title: EffectSchema.optionalKey(EffectSchema.String),
      url: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  body: EffectSchema.optionalKey(EffectSchema.String),
  runBy: EffectSchema.optionalKey(memberRefSchema),
});

export type AgentOrigin = typeof agentOriginSchema.Type;

export const agentRepositorySchema = EffectSchema.Struct({
  repository: EffectSchema.String,
  baseBranch: EffectSchema.NullOr(EffectSchema.String),
  headBranch: EffectSchema.NullOr(EffectSchema.String),
});

export type AgentRepository = typeof agentRepositorySchema.Type;

const agentPageSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  automationId: EffectSchema.NullOr(wireUuidSchema),
  origin: EffectSchema.optionalKey(agentOriginSchema),
  workspaceId: EffectSchema.String,
  repository: nullWhereAbsent(EffectSchema.NullOr(EffectSchema.String)),
  repositories: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  repositoryBranches: EffectSchema.optionalKey(EffectSchema.Array(agentRepositorySchema)),
  instructions: EffectSchema.optionalKey(EffectSchema.String),
  branch: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentPage = typeof agentPageSchema.Type;

export const agentPageAnswerSchema = EffectSchema.Struct({ agent: agentPageSchema });

export const agentListAnswerSchema = EffectSchema.Struct({
  agents: EffectSchema.Array(agentSummarySchema),
});

export const agentListedSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  owns: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentListed = typeof agentListedSchema.Type;

export const agentWorkspaceListAnswerSchema = EffectSchema.Struct({
  agents: EffectSchema.Array(agentListedSchema),
  nextOffset: EffectSchema.optionalKey(EffectSchema.Int),
});

type PullRequestAuthor = Pick<AgentPullRequest, "author" | "authorAvatarUrl" | "authorBot">;

export function pullRequestAuthorOf(pullRequest: PullRequestAuthor): PullRequestAuthor {
  const { author, authorAvatarUrl, authorBot } = pullRequest;

  return {
    ...(author === undefined ? undefined : { author }),
    ...(authorAvatarUrl === undefined ? undefined : { authorAvatarUrl }),
    ...(authorBot === undefined ? undefined : { authorBot }),
  };
}

export const AGENT_MILESTONE = {
  STARTED: "started",
  FAILED: "failed",
  CONTINUED: "continued",
  PULL_REQUEST_OPENED: "pull-request-opened",
  CHECKS_FAILED: "checks-failed",
  CHECKS_RERUN: "checks-rerun",
  CHECKS_PASSED: "checks-passed",
  REVIEWED: "reviewed",
  QUEUED: "queued",
  DEQUEUED: "dequeued",
  MERGED: "merged",
  CLOSED: "closed",
} as const;

export type AgentMilestoneKind = (typeof AGENT_MILESTONE)[keyof typeof AGENT_MILESTONE];

export const agentMilestoneSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literals(Object.values(AGENT_MILESTONE))),
  at: countedNumber,
  number: EffectSchema.optionalKey(countedNumber),
  failedChecks: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  by: EffectSchema.optionalKey(EffectSchema.String),
  review: optionalReadingUnknown(EffectSchema.Literals(Object.values(REVIEW_STATE))),
});

export type AgentMilestone = typeof agentMilestoneSchema.Type;

export const listedAgentSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  workspaceId: agentPageSchema.fields.workspaceId,
  repository: agentPageSchema.fields.repository,
  repositories: EffectSchema.optionalKey(EffectSchema.Array(agentRepositorySchema)),
  settledAt: EffectSchema.optionalKey(countedNumber),
  messagedAt: EffectSchema.optionalKey(countedNumber),
  milestones: EffectSchema.optionalKey(arrayReadingKnown(agentMilestoneSchema)),
});

export type ListedAgent = typeof listedAgentSchema.Type;

export function agentWorksForPerson(
  agent: Pick<ListedAgent, "worksFor" | "startedBy">,
  userId: string,
): boolean {
  return agent.worksFor === undefined
    ? agent.startedBy?.userId === userId
    : agent.worksFor.includes(userId);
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
    repositories: _repositories,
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

export const agentTurnChangesAnswerSchema = EffectSchema.Struct({
  files: EffectSchema.Array(changedFileSchema).check(
    EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_FILES),
  ),
  truncated: EffectSchema.Boolean,
});

export type AgentTurnChangesAnswer = typeof agentTurnChangesAnswerSchema.Type;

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

export const agentCallIdSchema = trimmedText(AGENT_BOUNDS.MAX_CALL_ID_CHARS);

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

export const storedObjectSchema = verbatimJsonSchema(WireValueSchema, {
  type: "object",
  additionalProperties: true,
});

export const TURN_ENDING = {
  STOPPED: "stopped",
  FAILED: "failed",
  ABANDONED: "abandoned",
} as const;

export type TurnEnding = (typeof TURN_ENDING)[keyof typeof TURN_ENDING];

const turnTokensSchema = EffectSchema.Struct({
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: countedNumber,
  cacheWriteTokens: EffectSchema.optionalKey(countedNumber),
});

export type TurnTokens = typeof turnTokensSchema.Type;

const recordedChoice = EffectSchema.String.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_CHOICE_CHARS),
);

const turnRecordFields = {
  model: EffectSchema.optionalKey(recordedChoice),
  effort: EffectSchema.optionalKey(recordedChoice),
  tokens: EffectSchema.optionalKey(turnTokensSchema),
  ending: optionalReadingUnknown(EffectSchema.Literals(Object.values(TURN_ENDING))),
  fastRefused: EffectSchema.optionalKey(EffectSchema.Boolean),
  changedFiles: EffectSchema.optionalKey(TurnFilesSummarySchema),
};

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

export const AGENT_SENDER = {
  MEMBER: "member",
  FORMER: "former",
  APP: "app",
  AUTOMATION: "automation",
  GITHUB: "github",
  SLACK: "slack",
} as const;

const agentSenderSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  userId: EffectSchema.optionalKey(EffectSchema.String),
  kind: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_SENDER))),
  agent: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  model: EffectSchema.optionalKey(recordedChoice),
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  automationId: EffectSchema.optionalKey(wireUuidSchema),
  via: EffectSchema.optionalKey(writeViaSchema),
});

export type AgentSender = typeof agentSenderSchema.Type;

export const PART_CUT_FIELD = {
  OUTPUT: "output",
  TEXT: "text",
} as const;

export type PartCutField = (typeof PART_CUT_FIELD)[keyof typeof PART_CUT_FIELD];

export const TRANSCRIPT_PARTS_QUERY = { PARTS: "parts", CUT: "cut" } as const;

const partCutSchema = EffectSchema.Struct({
  index: countedNumber,
  field: itemKind(EffectSchema.Literals(Object.values(PART_CUT_FIELD))),
  bytes: countedNumber,
  head: EffectSchema.String,
  tail: EffectSchema.String,
});

export type PartCut = typeof partCutSchema.Type;

export const agentPartAnswerSchema = EffectSchema.Struct({
  part: storedObjectSchema,
});

export type AgentPartAnswer = typeof agentPartAnswerSchema.Type;

export const agentTranscriptMessageSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  seq: EffectSchema.optionalKey(countedNumber),
  origin: optionalReadingUnknown(EffectSchema.Literals(Object.values(TURN_ORIGIN))),
  earlierOmitted: EffectSchema.optionalKey(EffectSchema.Boolean),
  role: itemKind(EffectSchema.Literals(Object.values(MESSAGE_ROLE))),
  parts: EffectSchema.Array(storedObjectSchema),
  cutParts: EffectSchema.optionalKey(arrayReadingKnown(partCutSchema)),
  metadata: EffectSchema.optionalKey(storedObjectSchema),
  sentBy: EffectSchema.optionalKey(agentSenderSchema),
  clientId: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_LINE_ID_CHARS)),
  ),
  sentAt: EffectSchema.optionalKey(countedNumber),
  arrivedIn: EffectSchema.optionalKey(
    EffectSchema.Struct({ journalId: EffectSchema.String, afterStep: countedNumber }),
  ),
  filesRestorable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  startedAt: EffectSchema.optionalKey(countedNumber),
  finishedAt: EffectSchema.optionalKey(countedNumber),
  ...turnRecordFields,
});

export type AgentTranscriptMessage = typeof agentTranscriptMessageSchema.Type;

const CURSOR_PATTERN = /^\d+:\d+$/u;

export const agentCursorSchema = EffectSchema.String.check(EffectSchema.isPattern(CURSOR_PATTERN));

export const AGENT_CURSOR_START = "0:0";

const agentUsageSchema = EffectSchema.Struct({
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: EffectSchema.optionalKey(countedNumber),
  costUsd: EffectSchema.optionalKey(countedNumber),
  payer: optionalReadingUnknown(agentPayerSchema),
});

export type AgentUsage = typeof agentUsageSchema.Type;

const agentSwitchReachSchema = EffectSchema.Struct({
  paidProviders: arrayReadingKnown(EffectSchema.String),
  macProviders: EffectSchema.optionalKey(arrayReadingKnown(EffectSchema.String)),
});

export type AgentSwitchReach = typeof agentSwitchReachSchema.Type;

const agentContextSchema = EffectSchema.Struct({
  windowTokens: countedNumber,
  compactionThresholdTokens: countedNumber,
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: EffectSchema.optionalKey(countedNumber),
  cacheWriteTokens: EffectSchema.optionalKey(countedNumber),
  estimated: EffectSchema.Struct({
    systemPromptTokens: countedNumber,
    toolDefinitionTokens: countedNumber,
    briefTokens: EffectSchema.optionalKey(countedNumber),
  }),
  measuredAt: countedNumber,
  compactedAt: EffectSchema.optionalKey(countedNumber),
});

export type AgentContext = typeof agentContextSchema.Type;

const agentDelegationStartSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  startedAt: countedNumber,
});

export type AgentDelegationStart = typeof agentDelegationStartSchema.Type;

const agentSubagentStandingSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  status: agentStatusSchema,
  model: EffectSchema.String,
  effort: EffectSchema.String,
  startedAt: countedNumber,
});

export type AgentSubagentStanding = typeof agentSubagentStandingSchema.Type;

const agentSubagentTitleSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  title: EffectSchema.String,
});

export type AgentSubagentTitle = typeof agentSubagentTitleSchema.Type;

const agentMessageReactionSchema = EffectSchema.Struct({
  messageId: EffectSchema.String,
  kind: EffectSchema.String,
  emoji: EffectSchema.String,
  agentId: EffectSchema.String,
  name: EffectSchema.String,
  model: EffectSchema.optionalKey(EffectSchema.String),
  face: EffectSchema.optionalKey(managerFaceSchema),
});

export type AgentMessageReaction = typeof agentMessageReactionSchema.Type;

const agentStandingCallSchema = EffectSchema.Struct({
  callId: EffectSchema.String,
  callerId: EffectSchema.String,
  startedAt: countedNumber,
});

export type AgentStandingCall = typeof agentStandingCallSchema.Type;

export const AGENT_LAUNCH = {
  WAITING: "waiting",
  ...DEVICE_LAUNCH_STEP,
} as const;

export type AgentLaunch = (typeof AGENT_LAUNCH)[keyof typeof AGENT_LAUNCH];

const hostAsleepSchema = EffectSchema.Struct({
  host: EffectSchema.optionalKey(EffectSchema.String),
});

export type HostAsleep = typeof hostAsleepSchema.Type;

export const agentMessagesAnswerSchema = EffectSchema.Struct({
  messages: arrayReadingKnown(agentTranscriptMessageSchema),
  cursor: agentCursorSchema,
  queue: EffectSchema.optionalKey(agentQueueSchema),
  boot: EffectSchema.optionalKey(agentBootSchema),
  earlier: EffectSchema.optionalKey(EffectSchema.String),
  status: agentStatusSchema,
  runStartedAt: EffectSchema.optionalKey(countedNumber),
  launch: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_LAUNCH))),
  launchUnstarted: optionalReadingUnknown(
    EffectSchema.Literals(Object.values(DEVICE_LAUNCH_UNSTARTED)),
  ),
  delegations: EffectSchema.optionalKey(EffectSchema.Array(agentDelegationStartSchema)),
  subagentTitles: EffectSchema.optionalKey(EffectSchema.Array(agentSubagentTitleSchema)),
  subagents: EffectSchema.optionalKey(EffectSchema.Array(agentSubagentStandingSchema)),
  calls: EffectSchema.optionalKey(EffectSchema.Array(agentStandingCallSchema)),
  reactions: EffectSchema.optionalKey(EffectSchema.Array(agentMessageReactionSchema)),
  title: EffectSchema.NullOr(EffectSchema.String),
  failureReason: EffectSchema.optionalKey(agentFailureSchema),
  hostLost: EffectSchema.optionalKey(EffectSchema.Struct({ host: EffectSchema.String })),
  hostAsleep: EffectSchema.optionalKey(hostAsleepSchema),
  usage: EffectSchema.optionalKey(agentUsageSchema),
  payer: optionalReadingUnknown(agentPayerSchema),
  payerSubscriptionId: EffectSchema.optionalKey(EffectSchema.String),
  context: EffectSchema.optionalKey(agentContextSchema),
  rewound: EffectSchema.optionalKey(countedNumber),
  switchReach: EffectSchema.optionalKey(agentSwitchReachSchema),
});

export type AgentMessagesAnswer = typeof agentMessagesAnswerSchema.Type;

export const agentBeforeSchema = EffectSchema.String.check(EffectSchema.isPattern(/^\d+$/u));

export const agentNewestAnswerSchema = EffectSchema.Struct({
  ...agentMessagesAnswerSchema.fields,
  before: EffectSchema.optionalKey(agentBeforeSchema),
});

export type AgentNewestAnswer = typeof agentNewestAnswerSchema.Type;

export const agentOlderAnswerSchema = EffectSchema.Struct({
  messages: arrayReadingKnown(agentTranscriptMessageSchema),
  before: EffectSchema.optionalKey(agentBeforeSchema),
});

export type AgentOlderAnswer = typeof agentOlderAnswerSchema.Type;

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
