import { Schema as EffectSchema } from "effect";
import { agentAttachmentsSchema, hasWordsOrFiles } from "../agents/agent-attachments.js";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { fromMessageSchema } from "../agents/agent-summary.js";
import { countedNumber, LATEST_INSTANT } from "../counted-number.js";
import { WireValueSchema } from "../json.js";
import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "../lenient-read.js";
import { memberRefSchema } from "../member-ref.js";
import { composerDraftClearSchema } from "../messages/composer-draft-clear.js";
import {
  agentPagePlaceSchema,
  pageVersionNumberSchema,
  taskPagePlaceSchema,
} from "../task-files/page-wire.js";
import { readMarkSchema } from "../tasks/read-mark.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { boundedText, filledText } from "../text-schema.js";
import { chosenIdSchema, wireUuidSchema } from "../wire-uuid.js";
import { writeViaSchema } from "../write-via.js";
import { recordingComparisonSchema, recordingMarksReadSchema } from "./recording-wire.js";

export const INBOX_BOUNDS = {
  MAX_KEY_CHARS: 80,
  MAX_TITLE_CHARS: 160,
  MAX_BLOCKS: 8,
  MAX_MARKDOWN_CHARS: 8_000,
  MAX_URL_CHARS: 2_000,
  MAX_CODE_LINES: 60,
  MAX_PATH_CHARS: 1_024,
  MAX_ALT_CHARS: 300,
  MAX_IMAGE_BYTES: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  MAX_LABEL_CHARS: 160,
  MAX_OPTIONS: 6,
  MAX_OPTION_DETAIL_CHARS: 600,
  MAX_FIELDS: 50,
  MAX_FIELD_VALUE_CHARS: 1_000,
  MAX_NOTE_CHARS: 4_000,
  MAX_REASON_CHARS: 600,
  MAX_ITEMS_READ: 200,
  MAX_SETTLED_TOLD: 20,
  MAX_CURSOR_CHARS: 64,
  MAX_CLIENT_KEY_CHARS: 128,
  MAX_MESSAGE_CHARS: 8_000,
  MAX_MESSAGES_READ: 50,
  MAX_MESSAGE_PICTURES: 8,
  MAX_STEPS: 50,
  MAX_STEP_CHARS: 600,
  MAX_SETUP_FACTS: 4,
  MAX_ADDRESSEE_CHARS: 512,
  MAX_OPTION_MEDIA: 12,
  MAX_POSTED_OPTION_MEDIA: 4,
  MAX_ASK_MEDIA: 12,
} as const;

export const INBOX_FIELD = {
  TEXT: "text",
  NUMBER: "number",
  SELECT: "select",
  BOOLEAN: "boolean",
} as const;

export const INBOX_STATUS = {
  OPEN: "open",
  ANSWERED: "answered",
  CLOSED: "closed",
} as const;

export type InboxStatus = (typeof INBOX_STATUS)[keyof typeof INBOX_STATUS];

export const INBOX_REPLY = {
  CHOSE: "chose",
  APPROVED: "approved",
  DECLINED: "declined",
  ANSWERED: "answered",
  DONE: "done",
  NOT_DONE: "not-done",
  SUBMITTED: "submitted",
  ACKNOWLEDGED: "acknowledged",
} as const;

export type InboxReplyKind = (typeof INBOX_REPLY)[keyof typeof INBOX_REPLY];

export const INBOX_ASK = {
  DECIDE: "decide",
  DO: "do",
  ANSWER: "answer",
  SETUP: "setup",
} as const;

export const SETUP_CARD = {
  CONNECT: "connect",
  MAC: "mac",
  CONFIRM: "confirm",
  HAND_OFF: "hand-off",
} as const;

export type SetupCard = (typeof SETUP_CARD)[keyof typeof SETUP_CARD];

export const INBOX_ASK_STATUS = {
  OPEN: "open",
  ANSWERED: "answered",
  REPLACED: "replaced",
  WITHDRAWN: "withdrawn",
} as const;

export type InboxAskStatus = (typeof INBOX_ASK_STATUS)[keyof typeof INBOX_ASK_STATUS];

export const WEB_ADDRESS = /^https?:\/\/\S+$/u;

export const INBOX_OPTION_MEDIA = {
  FILE: "file",
  PAGE: "page",
  LINK: "link",
  AGENT_PAGE: "agent-page",
} as const;

export const KNOWN_OPTION_MEDIA = [
  EffectSchema.Struct({
    type: itemKind(EffectSchema.Literal(INBOX_OPTION_MEDIA.FILE)),
    attachmentId: wireUuidSchema,
    mediaType: EffectSchema.String,
    caption: EffectSchema.optionalKey(EffectSchema.String),
    marks: EffectSchema.optionalKey(recordingMarksReadSchema),
  }),
  EffectSchema.Struct({
    type: itemKind(EffectSchema.Literal(INBOX_OPTION_MEDIA.PAGE)),
    pageId: wireUuidSchema,
    version: pageVersionNumberSchema,
    title: EffectSchema.String,
    place: taskPagePlaceSchema,
  }),
  EffectSchema.Struct({
    type: itemKind(EffectSchema.Literal(INBOX_OPTION_MEDIA.AGENT_PAGE)),
    pageId: wireUuidSchema,
    version: pageVersionNumberSchema,
    title: EffectSchema.String,
    place: agentPagePlaceSchema,
  }),
  EffectSchema.Struct({
    type: itemKind(EffectSchema.Literal(INBOX_OPTION_MEDIA.LINK)),
    url: EffectSchema.String.check(EffectSchema.isPattern(WEB_ADDRESS)),
    label: EffectSchema.optionalKey(EffectSchema.String),
  }),
] as const;

const inboxOptionMediaSchema = EffectSchema.Union([
  ...KNOWN_OPTION_MEDIA,
  EffectSchema.Struct({ type: unknownTypeOf(Object.values(INBOX_OPTION_MEDIA)) }),
]);

export type InboxReadOptionMedia = typeof inboxOptionMediaSchema.Type;

export const inboxOptionSchema = EffectSchema.Struct({
  label: filledText(INBOX_BOUNDS.MAX_LABEL_CHARS),
  detail: EffectSchema.optionalKey(boundedText(INBOX_BOUNDS.MAX_OPTION_DETAIL_CHARS)),
  media: EffectSchema.optionalKey(
    arrayReadingKnown(inboxOptionMediaSchema).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTION_MEDIA),
    ),
  ),
});

export type InboxOption = typeof inboxOptionSchema.Type;

export const inboxFieldSchema = EffectSchema.Struct({
  type: EffectSchema.Literals(Object.values(INBOX_FIELD)),
  label: filledText(INBOX_BOUNDS.MAX_LABEL_CHARS),
  required: EffectSchema.optionalKey(EffectSchema.Boolean),
  options: EffectSchema.optionalKey(
    EffectSchema.Array(filledText(INBOX_BOUNDS.MAX_LABEL_CHARS)).check(
      EffectSchema.isMinLength(2),
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
    ),
  ),
  recommended: EffectSchema.optionalKey(EffectSchema.String),
});

export type InboxField = typeof inboxFieldSchema.Type;

const inboxReadFieldSchema = EffectSchema.Struct({
  ...inboxFieldSchema.fields,
  type: literalsReadingUnknown(Object.values(INBOX_FIELD), INBOX_FIELD.TEXT),
});

export const RECOMMENDED_FIELDS = {
  recommended: EffectSchema.optionalKey(EffectSchema.String),
  recommendations: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.String).check(
      EffectSchema.isMinLength(2),
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
    ),
  ),
};

const inboxFieldValueSchema = EffectSchema.Union([
  boundedText(INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS),
  EffectSchema.Finite,
  EffectSchema.Boolean,
]);

export type InboxFieldValue = typeof inboxFieldValueSchema.Type;

export const inboxFormValueSchema = EffectSchema.Struct({
  label: filledText(INBOX_BOUNDS.MAX_LABEL_CHARS),
  value: inboxFieldValueSchema,
});

export type InboxFormValue = typeof inboxFormValueSchema.Type;

const inboxFormValuesSchema = EffectSchema.Array(inboxFormValueSchema).check(
  EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_FIELDS),
);

export type InboxFormValues = typeof inboxFormValuesSchema.Type;

const inboxReplySchema = EffectSchema.Struct({
  reply: EffectSchema.Literals(Object.values(INBOX_REPLY)),
  choices: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.String).check(
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
    ),
  ),
  values: EffectSchema.optionalKey(inboxFormValuesSchema),
  note: EffectSchema.optionalKey(boundedText(INBOX_BOUNDS.MAX_NOTE_CHARS)),
});

export type InboxReply = typeof inboxReplySchema.Type;

function unknownTypeOf(known: readonly string[]) {
  const knownTypes: ReadonlySet<string> = new Set(known);

  return EffectSchema.String.check(EffectSchema.makeFilter((type) => !knownTypes.has(type))).pipe(
    EffectSchema.brand("UnknownInboxType"),
  );
}

const stepIndexSchema = EffectSchema.Int.check(
  EffectSchema.isGreaterThanOrEqualTo(0),
  EffectSchema.isLessThan(INBOX_BOUNDS.MAX_STEPS),
);

export const DECIDE_FIELDS = {
  type: EffectSchema.Literal(INBOX_ASK.DECIDE),
  options: EffectSchema.Array(inboxOptionSchema).check(
    EffectSchema.isMinLength(2),
    EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
  ),
  multiple: EffectSchema.optionalKey(EffectSchema.Boolean),
  ...RECOMMENDED_FIELDS,
};

export const DO_FIELDS = {
  type: EffectSchema.Literal(INBOX_ASK.DO),
  steps: EffectSchema.Array(filledText(INBOX_BOUNDS.MAX_STEP_CHARS)).check(
    EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_STEPS),
  ),
};

export const ANSWER_FIELDS = answerFields(inboxFieldSchema);

export const setupChangeSchema = EffectSchema.Struct({
  from: inboxFieldValueSchema,
  to: inboxFieldValueSchema,
});

export const SETUP_WORDS = {
  key: filledText(INBOX_BOUNDS.MAX_LABEL_CHARS),
  title: filledText(INBOX_BOUNDS.MAX_TITLE_CHARS),
  detail: EffectSchema.optionalKey(boundedText(INBOX_BOUNDS.MAX_OPTION_DETAIL_CHARS)),
};

const setupWireName = filledText(INBOX_BOUNDS.MAX_LABEL_CHARS);

const setupDestinationSchema = EffectSchema.Struct({
  page: setupWireName,
  sub: EffectSchema.optionalKey(setupWireName),
  anchor: EffectSchema.optionalKey(setupWireName),
  workspaceId: EffectSchema.optionalKey(setupWireName),
});

export type SetupDestination = typeof setupDestinationSchema.Type;

export const SETUP_FIELDS = {
  type: EffectSchema.Literal(INBOX_ASK.SETUP),
  card: EffectSchema.Literals(Object.values(SETUP_CARD)),
  ...SETUP_WORDS,
  change: EffectSchema.optionalKey(setupChangeSchema),
  destination: EffectSchema.optionalKey(setupDestinationSchema),
  subject: EffectSchema.optionalKey(filledText(INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS)),
  facts: EffectSchema.optionalKey(
    EffectSchema.Array(
      EffectSchema.Struct({
        label: setupWireName,
        words: filledText(INBOX_BOUNDS.MAX_OPTION_DETAIL_CHARS),
      }),
    ).check(EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_SETUP_FACTS)),
  ),
  proposal: EffectSchema.optionalKey(WireValueSchema),
};

export function answerFields<F extends EffectSchema.Top>(field: F) {
  return {
    type: EffectSchema.Literal(INBOX_ASK.ANSWER),
    fields: EffectSchema.optionalKey(
      EffectSchema.Array(field).check(
        EffectSchema.isMinLength(1),
        EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_FIELDS),
      ),
    ),
  };
}

const ASK_STANDING_FIELDS = {
  status: literalsReadingUnknown(Object.values(INBOX_ASK_STATUS), INBOX_ASK_STATUS.REPLACED),
  withdrawnReason: EffectSchema.optionalKey(EffectSchema.String),
  withdrawnAt: EffectSchema.optionalKey(countedNumber),
  withdrawnBy: EffectSchema.optionalKey(EffectSchema.String),
  withdrawnNote: EffectSchema.optionalKey(
    EffectSchema.Struct({ id: EffectSchema.String, chatId: EffectSchema.String }),
  ),
};

export const inboxReadAskSchema = EffectSchema.Union([
  EffectSchema.Struct({
    ...DECIDE_FIELDS,
    type: itemKind(DECIDE_FIELDS.type),
    ...ASK_STANDING_FIELDS,
  }),
  EffectSchema.Struct({ ...DO_FIELDS, type: itemKind(DO_FIELDS.type), ...ASK_STANDING_FIELDS }),
  EffectSchema.Struct({
    ...answerFields(inboxReadFieldSchema),
    type: itemKind(ANSWER_FIELDS.type),
    ...ASK_STANDING_FIELDS,
  }),
  EffectSchema.Struct({
    ...SETUP_FIELDS,
    type: itemKind(SETUP_FIELDS.type),
    card: literalsReadingUnknown(Object.values(SETUP_CARD), SETUP_CARD.HAND_OFF),
    ...ASK_STANDING_FIELDS,
  }),
  EffectSchema.Struct({
    type: unknownTypeOf(Object.values(INBOX_ASK)),
    ...ASK_STANDING_FIELDS,
  }),
]);

export type InboxReadAsk = typeof inboxReadAskSchema.Type;

export const inboxAnswersSchema = EffectSchema.Struct({
  ask: wireUuidSchema,
  reply: literalsReadingUnknown(Object.values(INBOX_REPLY), INBOX_REPLY.ANSWERED),
  choices: inboxReplySchema.fields.choices,
  values: EffectSchema.optionalKey(inboxFormValuesSchema),
  steps: EffectSchema.optionalKey(
    EffectSchema.Array(stepIndexSchema).check(EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_STEPS)),
  ),
});

export type InboxAnswers = typeof inboxAnswersSchema.Type;

export const inboxPictureSideSchema = EffectSchema.Int.check(EffectSchema.isGreaterThan(0));

export const inboxAnswerFileSchema = EffectSchema.Struct({
  attachmentId: wireUuidSchema,
  name: EffectSchema.String,
  mediaType: EffectSchema.String,
  width: EffectSchema.optionalKey(inboxPictureSideSchema),
  height: EffectSchema.optionalKey(inboxPictureSideSchema),
  marks: EffectSchema.optionalKey(recordingMarksReadSchema),
  comparison: EffectSchema.optionalKey(recordingComparisonSchema),
});

export type InboxAnswerFile = typeof inboxAnswerFileSchema.Type;

export const INBOX_MESSAGE_AUTHOR = {
  MEMBER: "member",
  AGENT: "agent",
} as const;

export type InboxMessageAuthor = (typeof INBOX_MESSAGE_AUTHOR)[keyof typeof INBOX_MESSAGE_AUTHOR];

export const inboxSlackAuthorSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  picture: EffectSchema.optionalKey(EffectSchema.String),
});

export type InboxSlackAuthor = typeof inboxSlackAuthorSchema.Type;

export const inboxMessageSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  author: literalsReadingUnknown(Object.values(INBOX_MESSAGE_AUTHOR), INBOX_MESSAGE_AUTHOR.AGENT),
  member: EffectSchema.optionalKey(memberRefSchema),
  via: EffectSchema.optionalKey(writeViaSchema),
  slackAuthor: EffectSchema.optionalKey(inboxSlackAuthorSchema),
  text: EffectSchema.String,
  files: EffectSchema.optionalKey(EffectSchema.Array(inboxAnswerFileSchema)),
  ask: optionalReadingUnknown(inboxReadAskSchema),
  answers: EffectSchema.optionalKey(inboxAnswersSchema),
  addressedTo: EffectSchema.optionalKey(memberRefSchema),
  clientKey: EffectSchema.optionalKey(EffectSchema.String),
  createdAt: countedNumber,
});

export type InboxMessage = typeof inboxMessageSchema.Type;

export const inboxReplacementSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  key: EffectSchema.String,
  title: EffectSchema.String,
});

export type InboxReplacement = typeof inboxReplacementSchema.Type;

export const inboxItemSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  agentId: wireUuidSchema,
  key: EffectSchema.String,
  revision: countedNumber,
  version: countedNumber,
  title: EffectSchema.String,
  needsReply: EffectSchema.Boolean,
  status: literalsReadingUnknown(Object.values(INBOX_STATUS), INBOX_STATUS.CLOSED),
  startedBy: EffectSchema.optionalKey(memberRefSchema),
  waitsOn: EffectSchema.optionalKey(memberRefSchema),
  addressed: EffectSchema.optionalKey(EffectSchema.Boolean),
  answeredBy: EffectSchema.optionalKey(memberRefSchema),
  closedReason: EffectSchema.optionalKey(EffectSchema.String),
  closedBy: EffectSchema.optionalKey(memberRefSchema),
  replacedBy: optionalReadingUnknown(inboxReplacementSchema),
  fromMessage: optionalReadingUnknown(fromMessageSchema),
  chatThread: EffectSchema.optionalKey(EffectSchema.String),
  thread: EffectSchema.optionalKey(EffectSchema.Array(inboxMessageSchema)),
  postedAt: countedNumber,
  settledAt: EffectSchema.optionalKey(countedNumber),
  updatedAt: countedNumber,
  touched: EffectSchema.optionalKey(countedNumber),
  unread: EffectSchema.optionalKey(EffectSchema.Boolean),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  readThrough: EffectSchema.optionalKey(countedNumber),
  remindAt: EffectSchema.optionalKey(countedNumber),
  remindMessageId: EffectSchema.optionalKey(EffectSchema.String),
  setAside: EffectSchema.optionalKey(EffectSchema.Boolean),
  snoozedUntil: EffectSchema.optionalKey(countedNumber),
});

export type InboxItem = typeof inboxItemSchema.Type;

export const inboxCursorSchema = filledText(INBOX_BOUNDS.MAX_CURSOR_CHARS);

export const inboxAnswerSchema = EffectSchema.Struct({
  items: EffectSchema.Array(inboxItemSchema),
  cursor: EffectSchema.String,
});

export type InboxAnswer = typeof inboxAnswerSchema.Type;

export const inboxAcknowledgeRequestSchema = EffectSchema.Struct({
  revision: countedNumber,
  reply: EffectSchema.Literal(INBOX_REPLY.ACKNOWLEDGED),
  clientKey: filledText(INBOX_BOUNDS.MAX_CLIENT_KEY_CHARS),
});

export type InboxAcknowledgeRequest = typeof inboxAcknowledgeRequestSchema.Type;

const writtenIn = { txid: EffectSchema.optionalKey(EffectSchema.String) };

export const inboxAnsweredSchema = EffectSchema.Struct({
  item: inboxItemSchema,
  taken: EffectSchema.Boolean,
  ...writtenIn,
});

export const inboxCloseRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  revision: countedNumber,
  clientKey: filledText(INBOX_BOUNDS.MAX_CLIENT_KEY_CHARS),
  text: EffectSchema.optionalKey(
    EffectSchema.Trim.check(EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_MESSAGE_CHARS)),
  ),
  attachments: EffectSchema.optionalKey(agentAttachmentsSchema),
}).check(
  EffectSchema.makeFilter(
    ({ id, clientKey, text, attachments }) =>
      id === undefined || (id === clientKey && hasWordsOrFiles(text ?? "", attachments)),
  ),
);

export type InboxCloseRequest = typeof inboxCloseRequestSchema.Type;

export const inboxTakeBackRequestSchema = EffectSchema.Struct({
  clientKey: filledText(INBOX_BOUNDS.MAX_CLIENT_KEY_CHARS),
});

export type InboxTakeBackRequest = typeof inboxTakeBackRequestSchema.Type;

export const inboxHandOffRequestSchema = EffectSchema.Struct({
  revision: countedNumber,
  clientKey: filledText(INBOX_BOUNDS.MAX_CLIENT_KEY_CHARS),
});

export type InboxHandOffRequest = typeof inboxHandOffRequestSchema.Type;

export const INBOX_TAKE_BACK = {
  TAKEN: "taken",
  TOLD: "told",
  MOVED_ON: "moved-on",
} as const;

export const inboxTakenBackSchema = EffectSchema.Struct({
  item: inboxItemSchema,
  outcome: literalsReadingUnknown(Object.values(INBOX_TAKE_BACK), INBOX_TAKE_BACK.MOVED_ON),
});

export const inboxMessageRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  text: EffectSchema.Trim.check(EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_MESSAGE_CHARS)),
  attachments: EffectSchema.optionalKey(agentAttachmentsSchema),
  clientKey: filledText(INBOX_BOUNDS.MAX_CLIENT_KEY_CHARS),
  answers: EffectSchema.optionalKey(inboxAnswersSchema),
  revision: EffectSchema.optionalKey(countedNumber),
  broadcast: EffectSchema.optionalKey(EffectSchema.Boolean),
  showLinked: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  clearsDraft: EffectSchema.optionalKey(composerDraftClearSchema),
}).check(
  EffectSchema.makeFilter(
    ({ id, text, clientKey, attachments, answers }) =>
      (answers !== undefined || hasWordsOrFiles(text, attachments)) &&
      (id === undefined || id === clientKey),
  ),
);

export type InboxMessageRequest = typeof inboxMessageRequestSchema.Type;

export const inboxMessagedSchema = EffectSchema.Struct({ item: inboxItemSchema, ...writtenIn });

export const inboxStartRequestSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  title: EffectSchema.optionalKey(
    EffectSchema.Trim.check(
      EffectSchema.isNonEmpty(),
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_TITLE_CHARS),
    ),
  ),
  text: inboxMessageRequestSchema.fields.text,
  attachments: inboxMessageRequestSchema.fields.attachments,
  clientKey: inboxMessageRequestSchema.fields.clientKey,
  id: EffectSchema.optionalKey(chosenIdSchema),
}).check(
  EffectSchema.makeFilter(
    ({ id, clientKey, text, attachments }) =>
      hasWordsOrFiles(text, attachments) && (id === undefined || id === clientKey),
  ),
);

export type InboxStartRequest = typeof inboxStartRequestSchema.Type;

export const inboxItemHomeSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  taskId: EffectSchema.NullOr(wireUuidSchema),
  workspaceId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.optionalKey(EffectSchema.String),
});

export type InboxItemHome = typeof inboxItemHomeSchema.Type;

export const inboxReadStateSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  unread: EffectSchema.Boolean,
  ...writtenIn,
});

export const inboxReadMarkRequestSchema = EffectSchema.Struct({
  readMark: readMarkSchema,
  unreadFrom: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type InboxReadMarkRequest = typeof inboxReadMarkRequestSchema.Type;

export const inboxRemindRequestSchema = EffectSchema.Struct({
  until: EffectSchema.NullOr(countedNumber.check(EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT))),
  messageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type InboxRemindRequest = typeof inboxRemindRequestSchema.Type;

export const inboxItemRemindRequestSchema = EffectSchema.Struct({
  ...inboxRemindRequestSchema.fields,
  dueAt: EffectSchema.optionalKey(
    countedNumber.check(EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT)),
  ),
});

export type InboxItemRemindRequest = typeof inboxItemRemindRequestSchema.Type;

export const inboxReadAllRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.optionalKey(workspaceIdSchema),
});

export type InboxReadAllRequest = typeof inboxReadAllRequestSchema.Type;

export const inboxRankNowRequestSchema = EffectSchema.Struct({ workspaceId: workspaceIdSchema });

export const inboxRankNowSchema = EffectSchema.Struct({ queued: EffectSchema.Boolean });

export const inboxReadAllSchema = EffectSchema.Struct({ marked: countedNumber, ...writtenIn });
