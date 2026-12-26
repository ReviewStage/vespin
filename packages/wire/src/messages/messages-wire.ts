import { Schema as EffectSchema } from "effect";
import {
  hasWordsOrFiles,
  messageAttachmentsSchema,
  messageWordsSchema,
  uploadedAttachmentTypeSchema,
  uploadedByteCountSchema,
  withinUploadedTypeBytes,
} from "../agents/agent-attachments.js";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { agentSummarySchema } from "../agents/agent-summary.js";
import { trimmedText } from "../text-schema.js";
import { COMMENT_LINE_BOUNDS, MESSAGE_CHANNEL } from "../ui-message-metadata.js";
import { chosenIdSchema, wireUuidSchema } from "../wire-uuid.js";
import { composerDraftClearSchema } from "./composer-draft-clear.js";
import { AGENT_QUEUE_BOUNDS, agentQueueSchema } from "./queue-wire.js";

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

export const agentMessageAnswerSchema = EffectSchema.Struct({
  agent: agentSummarySchema,
  txid: EffectSchema.optionalKey(EffectSchema.String),
  queued: EffectSchema.optionalKey(agentQueueSchema),
});

export const agentChatSendAnswerSchema = EffectSchema.Struct({
  ...agentMessageAnswerSchema.fields,
  messageId: EffectSchema.String,
});
