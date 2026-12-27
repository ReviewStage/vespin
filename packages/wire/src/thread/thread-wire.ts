import { Schema as EffectSchema } from "effect";
import {
  hasWordsOrFiles,
  messageAttachmentsSchema,
  messageWordsSchema,
} from "../agents/agent-attachments.js";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { countedNumber } from "../counted-number.js";
import {
  DESCRIPTION_COMMENT_ENTRY,
  descriptionCommentThreadSchema,
} from "../description-comments/description-comments-wire.js";
import {
  INBOX_REPLY,
  inboxAnswerFileSchema,
  inboxAnswersSchema,
  inboxReadAskSchema,
} from "../inbox/inbox-wire.js";
import {
  arrayReadingKnown,
  itemKind,
  optionalReadingUnknown,
  readingUnknownAs,
} from "../lenient-read.js";
import { memberRefSchema } from "../member-ref.js";
import { managerChatReactionKindSchema } from "../messages/manager-chat-wire.js";
import { storedObjectSchema } from "../messages/transcript-wire.js";
import { readMarkSchema } from "../tasks/read-mark.js";
import { filledText, trimmedText } from "../text-schema.js";
import { MESSAGE_ROLE } from "../ui-message-metadata.js";
import { chosenIdSchema, wireUuidSchema } from "../wire-uuid.js";
import { writeViaSchema } from "../write-via.js";

const THREAD_BOUNDS = {
  MAX_CURSOR_CHARS: 200,
} as const;

export const THREAD_AUTHOR = {
  MEMBER: "member",
  AGENT: "agent",
  EXTERNAL: "external",
} as const;

export const THREAD_EXTERNAL_SOURCE = {
  APP: "app",
  AUTOMATION: "automation",
  GITHUB: "github",
  SLACK: "slack",
} as const;

const threadAuthorSchema = readingUnknownAs(
  EffectSchema.Union([
    EffectSchema.Struct({
      kind: EffectSchema.Literal(THREAD_AUTHOR.MEMBER),
      member: EffectSchema.optionalKey(memberRefSchema),
    }),
    EffectSchema.Struct({
      kind: EffectSchema.Literal(THREAD_AUTHOR.AGENT),
      agentId: EffectSchema.optionalKey(wireUuidSchema),
      model: EffectSchema.optionalKey(EffectSchema.String),
    }),
    EffectSchema.Struct({
      kind: EffectSchema.Literal(THREAD_AUTHOR.EXTERNAL),
      source: optionalReadingUnknown(EffectSchema.Literals(Object.values(THREAD_EXTERNAL_SOURCE))),
      automationId: EffectSchema.optionalKey(wireUuidSchema),
      name: EffectSchema.optionalKey(EffectSchema.String),
      picture: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ]),
  { kind: THREAD_AUTHOR.EXTERNAL },
);

export const MESSAGE_PART = {
  TEXT: "text",
  FILE: "file",
  ASK: "ask",
  ANSWERS: "answers",
  EVENT: "event",
  STORED: "stored",
  UNKNOWN: "unknown",
} as const;

const messageFileSchema = EffectSchema.Struct({
  ...inboxAnswerFileSchema.fields,
  name: EffectSchema.optionalKey(EffectSchema.String),
  caption: EffectSchema.optionalKey(EffectSchema.String),
  byteCount: EffectSchema.optionalKey(countedNumber),
});

const messagePartSchema = readingUnknownAs(
  EffectSchema.Union([
    EffectSchema.Struct({
      type: EffectSchema.Literal(MESSAGE_PART.TEXT),
      text: EffectSchema.String,
    }),
    EffectSchema.Struct({
      type: EffectSchema.Literal(MESSAGE_PART.FILE),
      file: messageFileSchema,
    }),
    EffectSchema.Struct({
      type: EffectSchema.Literal(MESSAGE_PART.ASK),
      itemId: EffectSchema.optionalKey(wireUuidSchema),
      ask: inboxReadAskSchema,
    }),
    EffectSchema.Struct({
      type: EffectSchema.Literal(MESSAGE_PART.ANSWERS),
      answers: inboxAnswersSchema,
    }),
    EffectSchema.Struct({
      type: EffectSchema.Literal(MESSAGE_PART.EVENT),
      event: itemKind(
        EffectSchema.Literals([
          DESCRIPTION_COMMENT_ENTRY.ASKED,
          DESCRIPTION_COMMENT_ENTRY.RESOLVED,
          DESCRIPTION_COMMENT_ENTRY.REOPENED,
        ]),
      ),
      askedAgentId: EffectSchema.optionalKey(wireUuidSchema),
    }),
    EffectSchema.Struct({
      type: EffectSchema.Literal(MESSAGE_PART.STORED),
      part: storedObjectSchema,
    }),
    EffectSchema.Struct({ type: EffectSchema.Literal(MESSAGE_PART.UNKNOWN) }),
  ]),
  { type: MESSAGE_PART.UNKNOWN },
);

const messageReactionSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  emoji: EffectSchema.String,
  by: threadAuthorSchema,
});

export const messageSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  threadId: wireUuidSchema,
  parentMessageId: EffectSchema.optionalKey(wireUuidSchema),
  seq: countedNumber,
  clientKey: EffectSchema.optionalKey(EffectSchema.String),
  role: itemKind(EffectSchema.Literals(Object.values(MESSAGE_ROLE))),
  author: threadAuthorSchema,
  via: EffectSchema.optionalKey(writeViaSchema),
  addressedTo: EffectSchema.optionalKey(memberRefSchema),
  parts: EffectSchema.Array(messagePartSchema).check(EffectSchema.isMinLength(1)),
  metadata: EffectSchema.optionalKey(storedObjectSchema),
  turnId: EffectSchema.optionalKey(wireUuidSchema),
  broadcast: EffectSchema.optionalKey(EffectSchema.Boolean),
  growing: EffectSchema.optionalKey(EffectSchema.Boolean),
  reactions: EffectSchema.optionalKey(arrayReadingKnown(messageReactionSchema)),
  pinned: EffectSchema.optionalKey(
    EffectSchema.Struct({
      at: countedNumber,
      by: EffectSchema.optionalKey(threadAuthorSchema),
    }),
  ),
  createdAt: countedNumber,
  placedAt: EffectSchema.optionalKey(countedNumber),
  finishedAt: EffectSchema.optionalKey(countedNumber),
  editedAt: EffectSchema.optionalKey(countedNumber),
  withdrawnAt: EffectSchema.optionalKey(countedNumber),
});

export type Message = typeof messageSchema.Type;

export const THREAD_KIND = {
  TRANSCRIPT: "transcript",
  MANAGER_CHAT: "manager_chat",
  INBOX: "inbox",
  DESCRIPTION_COMMENT: "description_comment",
} as const;

const { scope, quote, anchor, page, media, section, status, revision } =
  descriptionCommentThreadSchema.fields;

const threadSubjectSchema = EffectSchema.Union([
  EffectSchema.Struct({
    kind: itemKind(EffectSchema.Literal(THREAD_KIND.TRANSCRIPT)),
    conversationId: wireUuidSchema,
  }),
  EffectSchema.Struct({
    kind: itemKind(EffectSchema.Literal(THREAD_KIND.MANAGER_CHAT)),
    agentId: wireUuidSchema,
  }),
  EffectSchema.Struct({
    kind: itemKind(EffectSchema.Literal(THREAD_KIND.INBOX)),
    itemId: wireUuidSchema,
  }),
  EffectSchema.Struct({
    kind: itemKind(EffectSchema.Literal(THREAD_KIND.DESCRIPTION_COMMENT)),
    taskId: EffectSchema.optionalKey(wireUuidSchema),
    attachmentId: EffectSchema.optionalKey(wireUuidSchema),
    scope,
    quote,
    anchor,
    page,
    media,
    section,
    status,
    revision,
  }),
]);

const threadRepliesSchema = EffectSchema.Struct({
  count: countedNumber,
  lastAt: EffectSchema.optionalKey(countedNumber),
  repliers: EffectSchema.Array(threadAuthorSchema),
});

export const threadSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  subject: threadSubjectSchema,
  parentMessageId: EffectSchema.optionalKey(wireUuidSchema),
  replies: EffectSchema.optionalKey(threadRepliesSchema),
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  createdAt: countedNumber,
  updatedAt: EffectSchema.optionalKey(countedNumber),
});

export type Thread = typeof threadSchema.Type;

const THREAD_ANCHOR = {
  CONVERSATION: "conversation",
  AGENT: "agent",
  INBOX_ITEM: "inbox_item",
  TASK: "task",
  ATTACHMENT: "attachment",
  PAGE: "page",
} as const;

const cursorSchema = filledText(THREAD_BOUNDS.MAX_CURSOR_CHARS);

export const threadsForQuerySchema = EffectSchema.Struct({
  on: EffectSchema.Literals(Object.values(THREAD_ANCHOR)),
  id: wireUuidSchema,
  cursor: EffectSchema.optionalKey(cursorSchema),
});

export const threadsForAnswerSchema = EffectSchema.Struct({
  threads: arrayReadingKnown(threadSchema),
  nextCursor: EffectSchema.optionalKey(EffectSchema.String),
});

export const threadMessagesQuerySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  cursor: EffectSchema.optionalKey(cursorSchema),
});

export const threadMessagesAnswerSchema = EffectSchema.Struct({
  messages: arrayReadingKnown(messageSchema),
  nextCursor: EffectSchema.optionalKey(EffectSchema.String),
});

const writtenAnswersSchema = EffectSchema.Struct({
  ...inboxAnswersSchema.fields,
  reply: EffectSchema.Literals(Object.values(INBOX_REPLY)),
});

export const threadPostRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  parentMessageId: EffectSchema.optionalKey(wireUuidSchema),
  text: messageWordsSchema,
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  answers: EffectSchema.optionalKey(writtenAnswersSchema),
  broadcast: EffectSchema.optionalKey(EffectSchema.Boolean),
}).check(
  EffectSchema.makeFilter(
    ({ id, clientKey, text, attachments, answers }) =>
      (hasWordsOrFiles(text, attachments) || answers !== undefined) &&
      (id === undefined || id === clientKey),
  ),
);

export const threadEditRequestSchema = EffectSchema.Struct({
  text: messageWordsSchema,
  keep: EffectSchema.optionalKey(
    EffectSchema.Array(wireUuidSchema).check(
      EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS),
    ),
  ),
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  answers: EffectSchema.optionalKey(writtenAnswersSchema),
}).check(
  EffectSchema.makeFilter(
    ({ text, keep = [], attachments, answers }) =>
      hasWordsOrFiles(text, attachments) || keep.length > 0 || answers !== undefined,
  ),
);

export const threadReadRequestSchema = EffectSchema.Struct({ readMark: readMarkSchema });

const txid = EffectSchema.optionalKey(EffectSchema.String);

export const threadPostedSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  threadId: wireUuidSchema,
  txid,
});

export const threadMessageChangedSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
  txid,
});

export const threadReadAnswerSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.Boolean,
  txid,
});
