import { Schema as EffectSchema } from "effect";
import { agentAttachmentsSchema } from "../agents/agent-attachments.js";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { countedNumber } from "../counted-number.js";
import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "../lenient-read.js";
import { memberRefSchema } from "../member-ref.js";
import {
  managerChatReactionKindSchema,
  managerChatReactRequestSchema,
} from "../messages/manager-chat-wire.js";
import { pageVersionNumberSchema } from "../task-files/page-wire.js";
import {
  DESCRIPTION_COMMENT_BOUNDS,
  descriptionCommentSpanSchema,
} from "../tasks/description-comment-anchors.js";
import { readMarkSchema } from "../tasks/read-mark.js";
import { TASK_BOUNDS } from "../tasks/task-wire.js";
import { filledText } from "../text-schema.js";
import { chosenIdSchema, wireUuidSchema } from "../wire-uuid.js";

export const DESCRIPTION_COMMENT_SCOPE = {
  WORDS: "words",
  BLOCK: "block",
  ELEMENT: "element",
  PAGE: "page",
  MEDIA: "media",
} as const;

export type DescriptionCommentScope =
  (typeof DESCRIPTION_COMMENT_SCOPE)[keyof typeof DESCRIPTION_COMMENT_SCOPE];

export const DESCRIPTION_COMMENT_STATUS = {
  OPEN: "open",
  RESOLVED: "resolved",
} as const;

export type DescriptionCommentStatus =
  (typeof DESCRIPTION_COMMENT_STATUS)[keyof typeof DESCRIPTION_COMMENT_STATUS];

export const DESCRIPTION_COMMENT_ACTOR = {
  MEMBER: "member",
  AGENT: "agent",
} as const;

export type DescriptionCommentActor =
  (typeof DESCRIPTION_COMMENT_ACTOR)[keyof typeof DESCRIPTION_COMMENT_ACTOR];

export const descriptionCommentActorSchema = EffectSchema.Literals(
  Object.values(DESCRIPTION_COMMENT_ACTOR),
);

export const DESCRIPTION_COMMENT_ENTRY = {
  COMMENT: "comment",
  ASKED: "asked",
  RESOLVED: "resolved",
  REOPENED: "reopened",
} as const;

export type DescriptionCommentEntryKind =
  (typeof DESCRIPTION_COMMENT_ENTRY)[keyof typeof DESCRIPTION_COMMENT_ENTRY];

export const descriptionCommentWordsSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS),
  EffectSchema.isPattern(/\S/u),
);

const descriptionCommentClientKeySchema = filledText(
  DESCRIPTION_COMMENT_BOUNDS.MAX_CLIENT_KEY_CHARS,
);

const descriptionCommentWriterSchema = EffectSchema.Struct({
  actor: literalsReadingUnknown(
    Object.values(DESCRIPTION_COMMENT_ACTOR),
    DESCRIPTION_COMMENT_ACTOR.MEMBER,
  ),
  by: EffectSchema.optionalKey(memberRefSchema),
  agentId: EffectSchema.optionalKey(wireUuidSchema),
});

export type DescriptionCommentWriter = typeof descriptionCommentWriterSchema.Type;

const descriptionCommentAskedSchema = EffectSchema.Struct({
  actor: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTOR.AGENT),
  agentId: EffectSchema.optionalKey(wireUuidSchema),
});

export type DescriptionCommentAsked = typeof descriptionCommentAskedSchema.Type;

const descriptionCommentFileSchema = EffectSchema.Struct({
  attachmentId: wireUuidSchema,
  name: EffectSchema.String,
  mediaType: EffectSchema.String,
});

export type DescriptionCommentFile = typeof descriptionCommentFileSchema.Type;

export const descriptionCommentReactionSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  emoji: EffectSchema.String,
  by: memberRefSchema,
});

export type DescriptionCommentReaction = typeof descriptionCommentReactionSchema.Type;

const descriptionCommentFilesSchema = EffectSchema.optionalKey(agentAttachmentsSchema);

const descriptionCommentEntrySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  kind: itemKind(EffectSchema.Literals(Object.values(DESCRIPTION_COMMENT_ENTRY))),
  writer: descriptionCommentWriterSchema,
  words: EffectSchema.optionalKey(EffectSchema.String),
  files: EffectSchema.optionalKey(EffectSchema.Array(descriptionCommentFileSchema)),
  asked: optionalReadingUnknown(descriptionCommentAskedSchema),
  reactions: EffectSchema.optionalKey(arrayReadingKnown(descriptionCommentReactionSchema)),
  at: countedNumber,
  editedAt: EffectSchema.optionalKey(countedNumber),
});

export type DescriptionCommentEntry = typeof descriptionCommentEntrySchema.Type;

const descriptionCommentElementPathSchema = filledText(
  DESCRIPTION_COMMENT_BOUNDS.MAX_ELEMENT_PATH_CHARS,
);

const descriptionCommentPageSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  version: pageVersionNumberSchema,
  element: EffectSchema.optionalKey(EffectSchema.String),
});

const unitCoordinateSchema = EffectSchema.Finite.check(
  EffectSchema.isBetween({ minimum: 0, maximum: 1 }),
);

export const mediaRegionSchema = EffectSchema.Struct({
  x: unitCoordinateSchema,
  y: unitCoordinateSchema,
  width: unitCoordinateSchema,
  height: unitCoordinateSchema,
});

export type MediaRegion = typeof mediaRegionSchema.Type;

export const mediaTimestampMsSchema = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 0, maximum: 2 ** 31 - 1 }),
);

export const descriptionCommentMediaIdSchema = filledText(
  DESCRIPTION_COMMENT_BOUNDS.MAX_MEDIA_ID_CHARS,
);

const descriptionCommentMediaSchema = EffectSchema.Struct({
  id: descriptionCommentMediaIdSchema,
  region: EffectSchema.optionalKey(mediaRegionSchema),
  timestampMs: EffectSchema.optionalKey(mediaTimestampMsSchema),
});

export const descriptionCommentThreadSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  scope: literalsReadingUnknown(
    Object.values(DESCRIPTION_COMMENT_SCOPE),
    DESCRIPTION_COMMENT_SCOPE.BLOCK,
  ),
  quote: EffectSchema.String,
  anchor: EffectSchema.optionalKey(descriptionCommentSpanSchema),
  page: EffectSchema.optionalKey(descriptionCommentPageSchema),
  media: EffectSchema.optionalKey(descriptionCommentMediaSchema),
  section: EffectSchema.String,
  status: literalsReadingUnknown(
    Object.values(DESCRIPTION_COMMENT_STATUS),
    DESCRIPTION_COMMENT_STATUS.OPEN,
  ),
  entries: arrayReadingKnown(descriptionCommentEntrySchema),
  createdAt: countedNumber,
  updatedAt: countedNumber,
  revision: countedNumber,
  readThrough: optionalReadingUnknown(countedNumber),
  markedUnread: optionalReadingUnknown(EffectSchema.Boolean),
});

export type DescriptionCommentThread = typeof descriptionCommentThreadSchema.Type;

const descriptionCommentMediaCountSchema = EffectSchema.Struct({
  open: countedNumber,
  total: countedNumber,
  unread: optionalReadingUnknown(countedNumber),
});

export type DescriptionCommentMediaCount = typeof descriptionCommentMediaCountSchema.Type;

export const descriptionCommentMediaCountsAnswerSchema = EffectSchema.Struct({
  counts: EffectSchema.Record(EffectSchema.String, descriptionCommentMediaCountSchema),
});

export const mediaCommentCountsRequestSchema = EffectSchema.Struct({
  ids: EffectSchema.Array(descriptionCommentMediaIdSchema).check(
    EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA),
  ),
});

export const pageCommentCountsRequestSchema = EffectSchema.Struct({
  ids: EffectSchema.Array(wireUuidSchema).check(
    EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_PAGES),
  ),
});

export const mediaCommentsAnswerSchema = EffectSchema.Struct({
  threads: EffectSchema.Array(descriptionCommentThreadSchema),
});

export const DESCRIPTION_COMMENTS_CURSOR_START = "0";

export const descriptionCommentsCursorSchema = filledText(
  DESCRIPTION_COMMENT_BOUNDS.MAX_CURSOR_CHARS,
);

export const descriptionCommentsAnswerSchema = EffectSchema.Struct({
  threads: EffectSchema.Array(descriptionCommentThreadSchema),
  cursor: EffectSchema.String,
});

export type DescriptionCommentsAnswer = typeof descriptionCommentsAnswerSchema.Type;

const ANCHOR_TEXT = EffectSchema.String.check(EffectSchema.isMaxLength(TASK_BOUNDS.MAX_BODY_CHARS));

const defaultRecipientSchema = EffectSchema.optionalKey(wireUuidSchema);

const descriptionCommentDescriptionStartSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  clientKey: descriptionCommentClientKeySchema,
  scope: EffectSchema.Literals([DESCRIPTION_COMMENT_SCOPE.WORDS, DESCRIPTION_COMMENT_SCOPE.BLOCK]),
  quote: filledText(DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS),
  anchor: descriptionCommentSpanSchema,
  text: ANCHOR_TEXT,
  words: descriptionCommentWordsSchema,
  attachments: descriptionCommentFilesSchema,
  to: defaultRecipientSchema,
});

const reviewAlongSchema = EffectSchema.optionalKey(
  EffectSchema.Array(wireUuidSchema).check(
    EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_THREADS_PER_DESCRIPTION),
  ),
);

export const descriptionCommentPageStartSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  clientKey: descriptionCommentClientKeySchema,
  page: EffectSchema.Struct({ id: wireUuidSchema, version: pageVersionNumberSchema }),
  element: EffectSchema.optionalKey(
    EffectSchema.Struct({
      path: descriptionCommentElementPathSchema,
      quote: filledText(DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS),
      section: EffectSchema.String.check(
        EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_SECTION_CHARS),
      ),
      words: EffectSchema.optionalKey(EffectSchema.Literal(true)),
    }),
  ),
  words: descriptionCommentWordsSchema,
  attachments: descriptionCommentFilesSchema,
  to: defaultRecipientSchema,
  held: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  along: reviewAlongSchema,
});

export const descriptionCommentMediaStartSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  clientKey: descriptionCommentClientKeySchema,
  media: descriptionCommentMediaSchema,
  quote: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS)),
  ),
  words: descriptionCommentWordsSchema,
  attachments: descriptionCommentFilesSchema,
  to: defaultRecipientSchema,
  held: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  along: reviewAlongSchema,
});

export type DescriptionCommentStartRequest = typeof descriptionCommentDescriptionStartSchema.Type;

export type DescriptionCommentPageStart = typeof descriptionCommentPageStartSchema.Type;

export type DescriptionCommentMediaStart = typeof descriptionCommentMediaStartSchema.Type;

export const descriptionCommentStartRequestSchema = EffectSchema.Union([
  descriptionCommentDescriptionStartSchema,
  descriptionCommentPageStartSchema,
  descriptionCommentMediaStartSchema,
]);

export type DescriptionCommentStart = typeof descriptionCommentStartRequestSchema.Type;

export const DESCRIPTION_COMMENT_ACTION = {
  REPLY: "reply",
  EDIT: "edit",
  DELETE: "delete",
  RESOLVE: "resolve",
  REOPEN: "reopen",
  DELETE_THREAD: "delete-thread",
  REACT: "react",
  ASK: "ask",
} as const;

export const descriptionCommentActionRequestSchema = EffectSchema.Union([
  EffectSchema.Struct({
    action: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTION.REPLY),
    clientKey: descriptionCommentClientKeySchema,
    words: descriptionCommentWordsSchema,
    attachments: descriptionCommentFilesSchema,
    to: defaultRecipientSchema,
    held: EffectSchema.optionalKey(EffectSchema.Literal(true)),
    along: reviewAlongSchema,
  }),
  EffectSchema.Struct({
    action: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTION.EDIT),
    entry: wireUuidSchema,
    words: descriptionCommentWordsSchema,
    keep: EffectSchema.optionalKey(
      EffectSchema.Array(wireUuidSchema).check(
        EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS),
      ),
    ),
    attachments: descriptionCommentFilesSchema,
  }),
  EffectSchema.Struct({
    action: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTION.DELETE),
    entry: wireUuidSchema,
  }),
  EffectSchema.Struct({ action: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTION.RESOLVE) }),
  EffectSchema.Struct({ action: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTION.REOPEN) }),
  EffectSchema.Struct({ action: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTION.DELETE_THREAD) }),
  EffectSchema.Struct({
    action: EffectSchema.Literal(DESCRIPTION_COMMENT_ACTION.REACT),
    entry: wireUuidSchema,
    ...managerChatReactRequestSchema.fields,
  }),
]);

export type DescriptionCommentActionRequest = typeof descriptionCommentActionRequestSchema.Type;

export interface DescriptionCommentAskRequest {
  readonly action: typeof DESCRIPTION_COMMENT_ACTION.ASK;
  readonly clientKey: string;
  readonly to: DescriptionCommentAsked;
}

export const DESCRIPTION_COMMENT_REFUSAL = {
  TOO_MANY: "too-many",
  NO_WORDS: "no-words",
  NOT_YOURS: "not-yours",
  NO_ENTRY: "no-entry",
  KEY_TAKEN: "key-taken",
  TOO_MANY_FILES: "too-many-files",
} as const;

export type DescriptionCommentRefusal =
  (typeof DESCRIPTION_COMMENT_REFUSAL)[keyof typeof DESCRIPTION_COMMENT_REFUSAL];

const writtenTxidSchema = EffectSchema.optionalKey(EffectSchema.String);

export const commentReadMarkRequestSchema = EffectSchema.Struct({ readMark: readMarkSchema });

export const commentReadMarkAnswerSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  readThrough: optionalReadingUnknown(countedNumber),
  markedUnread: EffectSchema.Boolean,
  txid: EffectSchema.String,
});

const commentVersionSchema = EffectSchema.Struct({
  text: EffectSchema.String,
  writtenAt: countedNumber,
  replacedAt: countedNumber,
});

export const commentVersionsAnswerSchema = EffectSchema.Struct({
  versions: EffectSchema.Array(commentVersionSchema),
});

export const descriptionCommentThreadAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    thread: descriptionCommentThreadSchema,
    unsent: EffectSchema.optionalKey(arrayReadingKnown(descriptionCommentAskedSchema)),
    txid: writtenTxidSchema,
  }),
  EffectSchema.Struct({ deleted: wireUuidSchema, txid: writtenTxidSchema }),
  EffectSchema.Struct({
    refused: literalsReadingUnknown(
      Object.values(DESCRIPTION_COMMENT_REFUSAL),
      DESCRIPTION_COMMENT_REFUSAL.KEY_TAKEN,
    ),
  }),
]);

export type DescriptionCommentThreadAnswer = typeof descriptionCommentThreadAnswerSchema.Type;

const START_STATUSES = [201, 200] as const;

export const commentStartAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(START_STATUSES),
  body: descriptionCommentThreadAnswerSchema,
});
