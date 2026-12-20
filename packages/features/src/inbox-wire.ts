import {
  arrayReadingKnown,
  isWireBoolean,
  isWireNumber,
  isWireString,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  THREAD_LINE_EVENT,
  type ThreadLineMetadata,
  WireValueSchema,
} from "@repo/wire";
import { Record as EffectRecord, Schema as EffectSchema, Predicate } from "effect";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  agentAttachmentsSchema,
  fromMessageSchema,
  hasWordsOrFiles,
} from "./agent-wire.js";
import { AUDIO_TYPE } from "./audio-signature.js";
import { taskRefSchema } from "./cli-task-ref.js";
import { composerDraftClearSchema } from "./composer-draft-clear.js";
import { fileMarkers, markersAsNames, unescapedMarkers } from "./file-marker.js";
import { githubRepositoryFullNameSchema } from "./github-repositories-wire.js";
import { commitShaSchema } from "./link-grammar.js";
import { fenceOpened } from "./markdown-fence.js";
import { LINK_PIECE, type LinkPiece, linkLabels, linkPieces, linkSpans } from "./mention-link.js";
import { agentPagePlaceSchema, pageVersionNumberSchema, taskPagePlaceSchema } from "./page-wire.js";
import { readMarkSchema } from "./read-mark.js";
import {
  type RecordingComparisonWire,
  type RecordingMark,
  recordingComparisonSchema,
  recordingMarksReadSchema,
} from "./recording-wire.js";
import {
  chosenIdSchema,
  countedNumber,
  LATEST_INSTANT,
  memberRefSchema,
  wireUuidSchema,
} from "./service-wire.js";
import { CODE_PATH_MAX_CHARS, codeLineSchema, workspaceIdSchema } from "./task-wire.js";
import { boundedText, filledText } from "./text-schema.js";
import { MP4_TYPE, WEBM_TYPE } from "./video-signature.js";
import { writeViaSchema } from "./write-via.js";

export const INBOX_WIRE_VERSION = 5;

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

export const INBOX_TOOL = {
  POST: "inbox_post",
  WITHDRAW: "inbox_withdraw_ask",
  LIST: "inbox_list_threads",
  READ: "inbox_read_thread",
} as const;

export const INBOX_BLOCK = {
  MARKDOWN: "markdown",
  LINK: "link",
  CODE: "code",
  IMAGE: "image",
} as const;

export const INBOX_IMAGE_TYPE = {
  PNG: AGENT_ATTACHMENT_TYPE.PNG,
  JPEG: AGENT_ATTACHMENT_TYPE.JPEG,
  WEBP: AGENT_ATTACHMENT_TYPE.WEBP,
} as const;

export type InboxImageType = (typeof INBOX_IMAGE_TYPE)[keyof typeof INBOX_IMAGE_TYPE];

export const INBOX_FILE_TYPE = {
  ...AGENT_ATTACHMENT_TYPE,
  WEBM: WEBM_TYPE,
  MP4: MP4_TYPE,
  ...AUDIO_TYPE,
} as const;

export type InboxFileType = (typeof INBOX_FILE_TYPE)[keyof typeof INBOX_FILE_TYPE];

export const INBOX_RESPONSE = {
  CHOICE: "choice",
  APPROVAL: "approval",
  TEXT: "text",
  TODO: "task",
  FORM: "form",
  NONE: "none",
} as const;

export const INBOX_FIELD = {
  TEXT: "text",
  NUMBER: "number",
  SELECT: "select",
  BOOLEAN: "boolean",
} as const;

export const BOOLEAN_ANSWER = {
  YES: "Yes",
  NO: "No",
} as const;

type BooleanAnswer = (typeof BOOLEAN_ANSWER)[keyof typeof BOOLEAN_ANSWER];

export function booleanOfAnswer(answer: BooleanAnswer): boolean {
  return answer === BOOLEAN_ANSWER.YES;
}

export function answerOfBoolean(value: boolean): BooleanAnswer {
  return value ? BOOLEAN_ANSWER.YES : BOOLEAN_ANSWER.NO;
}

export const INBOX_STATUS = {
  OPEN: "open",
  ANSWERED: "answered",
  CLOSED: "closed",
} as const;

export type InboxStatus = (typeof INBOX_STATUS)[keyof typeof INBOX_STATUS];

export const INBOX_PRIORITY_BOUNDS = {
  MAX_REASON_CHARS: 48,
  MAX_WHY_CHARS: 200,
  MAX_BUNDLE_CHARS: 40,
} as const;

export const INBOX_STATUS_MOVES = {
  [INBOX_STATUS.OPEN]: [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED, INBOX_STATUS.CLOSED],
  [INBOX_STATUS.ANSWERED]: [INBOX_STATUS.OPEN],
  [INBOX_STATUS.CLOSED]: [INBOX_STATUS.OPEN],
} as const satisfies Record<InboxStatus, readonly InboxStatus[]>;

export const NONE_OF_THESE = "None of these";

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

export const INBOX_ASK_STATUS_MOVES = {
  [INBOX_ASK_STATUS.OPEN]: [
    INBOX_ASK_STATUS.ANSWERED,
    INBOX_ASK_STATUS.REPLACED,
    INBOX_ASK_STATUS.WITHDRAWN,
  ],
  [INBOX_ASK_STATUS.ANSWERED]: [INBOX_ASK_STATUS.OPEN],
  [INBOX_ASK_STATUS.REPLACED]: [],
  [INBOX_ASK_STATUS.WITHDRAWN]: [INBOX_ASK_STATUS.OPEN],
} as const satisfies Record<InboxAskStatus, readonly InboxAskStatus[]>;

export const INBOX_SETTLED_REASON = {
  TASK_DONE: "Its task is done.",
  TASK_CANCELED: "Its task was canceled.",
  AGENT_ARCHIVED: "Its agent was archived.",
  WITH_CHIEF_OF_STAFF: "With Chief of Staff.",
} as const;

export type InboxSettledReason = (typeof INBOX_SETTLED_REASON)[keyof typeof INBOX_SETTLED_REASON];

export function statusesMovingTo<Status extends string>(
  moves: Readonly<Record<Status, readonly Status[]>>,
  to: Status,
  from: readonly Status[] = EffectRecord.keys(moves),
): Status[] {
  return from.filter((status) => moves[status].includes(to));
}

export const INBOX_APPROVAL_OPTION = {
  APPROVE: "Approve",
  DECLINE: "Decline",
} as const;

const inboxKeySchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_KEY_CHARS),
  EffectSchema.isPattern(/^[a-z0-9][a-z0-9._-]*$/u),
);

const WEB_ADDRESS = /^https?:\/\/\S+$/u;

const SECURE_WEB_ADDRESS = /^https:\/\/\S+$/u;

const WORD_BLOCKS = [
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_BLOCK.MARKDOWN),
    text: filledText(INBOX_BOUNDS.MAX_MARKDOWN_CHARS),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_BLOCK.LINK),
    url: EffectSchema.String.check(
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_URL_CHARS),
      EffectSchema.isPattern(WEB_ADDRESS),
    ),
    label: filledText(INBOX_BOUNDS.MAX_LABEL_CHARS),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_BLOCK.CODE),
    repo: githubRepositoryFullNameSchema,
    path: filledText(CODE_PATH_MAX_CHARS),
    startLine: codeLineSchema,
    endLine: codeLineSchema,
    sha: commitShaSchema,
  }),
] as const;

const imageWords = { alt: filledText(INBOX_BOUNDS.MAX_ALT_CHARS) };

const inboxPostBlockSchema = EffectSchema.Union([
  ...WORD_BLOCKS,
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_BLOCK.IMAGE),
    path: filledText(INBOX_BOUNDS.MAX_PATH_CHARS),
    ...imageWords,
  }),
]);

export type InboxPostBlock = typeof inboxPostBlockSchema.Type;

const inboxPostBlocksSchema = EffectSchema.Array(inboxPostBlockSchema).check(
  EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_BLOCKS),
);

export const INBOX_OPTION_MEDIA = {
  FILE: "file",
  PAGE: "page",
  LINK: "link",
  AGENT_PAGE: "agent-page",
} as const;

const KNOWN_OPTION_MEDIA = [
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

export type InboxOptionMedia = (typeof KNOWN_OPTION_MEDIA)[number]["Type"];

const inboxOptionMediaSchema = EffectSchema.Union([
  ...KNOWN_OPTION_MEDIA,
  EffectSchema.Struct({ type: unknownTypeOf(Object.values(INBOX_OPTION_MEDIA)) }),
]);

export type InboxReadOptionMedia = typeof inboxOptionMediaSchema.Type;

const isKnownOptionMedia = EffectSchema.is(EffectSchema.Union(KNOWN_OPTION_MEDIA));

export function optionFileIds(ask: InboxReadAsk | undefined): ReadonlySet<string> {
  if (ask === undefined || ask.type !== INBOX_ASK.DECIDE || !("options" in ask)) return new Set();

  return new Set(
    ask.options.flatMap((option) =>
      knownOptionMedia(option).flatMap((media) =>
        media.type === INBOX_OPTION_MEDIA.FILE ? [media.attachmentId] : [],
      ),
    ),
  );
}

export function knownOptionMedia(option: {
  readonly media?: readonly InboxReadOptionMedia[] | undefined;
}): readonly InboxOptionMedia[] {
  return (option.media ?? []).filter(isKnownOptionMedia);
}

export const LINKED_MEDIA = {
  PICTURE: "picture",
  RECORDING: "recording",
} as const;

export type LinkedMedia = (typeof LINKED_MEDIA)[keyof typeof LINKED_MEDIA];

const PUBLIC_BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

const LINKED_MEDIA_EXTENSION: ReadonlyMap<string, LinkedMedia> = new Map([
  ["png", LINKED_MEDIA.PICTURE],
  ["jpg", LINKED_MEDIA.PICTURE],
  ["jpeg", LINKED_MEDIA.PICTURE],
  ["webp", LINKED_MEDIA.PICTURE],
  ["gif", LINKED_MEDIA.PICTURE],
  ["webm", LINKED_MEDIA.RECORDING],
  ["mp4", LINKED_MEDIA.RECORDING],
]);

function addressOf(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

export function linkedMediaOf(url: string): LinkedMedia | undefined {
  const address = addressOf(url);

  if (address === undefined || address.protocol !== "https:") return undefined;

  if (!address.hostname.endsWith(PUBLIC_BLOB_HOST_SUFFIX)) return undefined;
  const name = address.pathname.slice(address.pathname.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");

  return dot < 0 ? undefined : LINKED_MEDIA_EXTENSION.get(name.slice(dot + 1).toLowerCase());
}

export type InboxOptionFile = Extract<InboxOptionMedia, { type: typeof INBOX_OPTION_MEDIA.FILE }>;

export type InboxOptionPage = Extract<
  InboxOptionMedia,
  { type: typeof INBOX_OPTION_MEDIA.PAGE | typeof INBOX_OPTION_MEDIA.AGENT_PAGE }
>;

export function isOptionPage(media: InboxOptionMedia): media is InboxOptionPage {
  return media.type === INBOX_OPTION_MEDIA.PAGE || media.type === INBOX_OPTION_MEDIA.AGENT_PAGE;
}

const inboxOptionSchema = EffectSchema.Struct({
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

const inboxFieldSchema = EffectSchema.Struct({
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

const FIELD_INPUT_KEYS = {
  label: inboxFieldSchema.fields.label,
  required: inboxFieldSchema.fields.required,
};

const inboxFieldInputSchema = EffectSchema.Union([
  EffectSchema.Struct({ type: EffectSchema.Literal(INBOX_FIELD.TEXT), ...FIELD_INPUT_KEYS }),
  EffectSchema.Struct({ type: EffectSchema.Literal(INBOX_FIELD.NUMBER), ...FIELD_INPUT_KEYS }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_FIELD.SELECT),
    ...FIELD_INPUT_KEYS,
    options: inboxFieldSchema.fields.options.schema,
    recommended: inboxFieldSchema.fields.recommended,
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_FIELD.BOOLEAN),
    ...FIELD_INPUT_KEYS,
    recommended: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(BOOLEAN_ANSWER))),
  }),
]);

const recommendedInputSchema = EffectSchema.Union([
  EffectSchema.String,
  EffectSchema.Array(EffectSchema.String).check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
  ),
]);

const RECOMMENDED_FIELDS = {
  recommended: EffectSchema.optionalKey(EffectSchema.String),
  recommendations: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.String).check(
      EffectSchema.isMinLength(2),
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
    ),
  ),
};

interface Recommending {
  readonly recommended?: string | readonly string[];
  readonly recommendations?: readonly string[];
}

export function recommendedLabels(choice: Recommending): readonly string[] {
  if (choice.recommendations !== undefined) return choice.recommendations;

  if (choice.recommended === undefined) return [];

  return Predicate.isString(choice.recommended) ? [choice.recommended] : choice.recommended;
}

type KeptRecommendationResult = {
  recommended?: string;
  recommendations?: readonly string[];
};

function keptRecommendation(choice: Recommending): KeptRecommendationResult {
  const labels = recommendedLabels(choice);
  const [first] = labels;

  if (first === undefined) return {};

  return labels.length === 1
    ? { recommended: first }
    : { recommended: first, recommendations: labels };
}

const inboxResponseSchema = EffectSchema.Union([
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_RESPONSE.CHOICE),
    options: EffectSchema.Array(inboxOptionSchema).check(
      EffectSchema.isMinLength(2),
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
    ),
    multiple: EffectSchema.optionalKey(EffectSchema.Boolean),
    ...RECOMMENDED_FIELDS,
  }),
  EffectSchema.Struct({ type: EffectSchema.Literal(INBOX_RESPONSE.APPROVAL) }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_RESPONSE.TEXT),
    placeholder: EffectSchema.optionalKey(boundedText(INBOX_BOUNDS.MAX_LABEL_CHARS)),
  }),
  EffectSchema.Struct({ type: EffectSchema.Literal(INBOX_RESPONSE.TODO) }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(INBOX_RESPONSE.FORM),
    fields: EffectSchema.Array(inboxFieldSchema).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_FIELDS),
    ),
  }),
  EffectSchema.Struct({ type: EffectSchema.Literal(INBOX_RESPONSE.NONE) }),
]);

type InboxResponse = typeof inboxResponseSchema.Type;

export type InboxChoice = Extract<InboxResponse, { type: typeof INBOX_RESPONSE.CHOICE }>;

export type InboxForm = Extract<InboxResponse, { type: typeof INBOX_RESPONSE.FORM }>;

export const inboxPostInputSchema = EffectSchema.Struct({
  key: inboxKeySchema,
  title: filledText(INBOX_BOUNDS.MAX_TITLE_CHARS),
  blocks: EffectSchema.optionalKey(inboxPostBlocksSchema),
  response: inboxResponseSchema,
  needsReply: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type InboxPost = typeof inboxPostInputSchema.Type;

export const inboxListInputSchema = EffectSchema.Struct({
  of: EffectSchema.Union([
    EffectSchema.Struct({ agentId: wireUuidSchema }),
    EffectSchema.Struct({ taskId: taskRefSchema }),
  ]),
  status: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(INBOX_STATUS))),
});

export const inboxReadThreadInputSchema = EffectSchema.Struct({
  threadId: wireUuidSchema,
  before: EffectSchema.optionalKey(wireUuidSchema),
});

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

type InboxFormValues = typeof inboxFormValuesSchema.Type;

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

const DECIDE_FIELDS = {
  type: EffectSchema.Literal(INBOX_ASK.DECIDE),
  options: EffectSchema.Array(inboxOptionSchema).check(
    EffectSchema.isMinLength(2),
    EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
  ),
  multiple: EffectSchema.optionalKey(EffectSchema.Boolean),
  ...RECOMMENDED_FIELDS,
};

const DO_FIELDS = {
  type: EffectSchema.Literal(INBOX_ASK.DO),
  steps: EffectSchema.Array(filledText(INBOX_BOUNDS.MAX_STEP_CHARS)).check(
    EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_STEPS),
  ),
};

const ANSWER_FIELDS = answerFields(inboxFieldSchema);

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

const SETUP_FIELDS = {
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

function answerFields<F extends EffectSchema.Top>(field: F) {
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

const inboxAskSchema = EffectSchema.Union([
  EffectSchema.Struct(DECIDE_FIELDS),
  EffectSchema.Struct(DO_FIELDS),
  EffectSchema.Struct(ANSWER_FIELDS),
  EffectSchema.Struct(SETUP_FIELDS),
]);

export type InboxAsk = typeof inboxAskSchema.Type;

export type InboxSetupAsk = Extract<InboxAsk, { type: typeof INBOX_ASK.SETUP }>;

function askInputSchema<V extends EffectSchema.Top, F extends EffectSchema.Top>(
  pageVersion: V,
  field: F,
) {
  const media = EffectSchema.Union([
    EffectSchema.Struct({
      path: filledText(INBOX_BOUNDS.MAX_PATH_CHARS),
      caption: EffectSchema.optionalKey(filledText(INBOX_BOUNDS.MAX_ALT_CHARS)),
    }),
    EffectSchema.Struct({ page: wireUuidSchema, version: pageVersion }),
    EffectSchema.Struct({
      url: EffectSchema.String.check(
        EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_URL_CHARS),
        EffectSchema.isPattern(SECURE_WEB_ADDRESS),
      ),
      label: EffectSchema.optionalKey(filledText(INBOX_BOUNDS.MAX_LABEL_CHARS)),
    }),
  ]);

  const option = EffectSchema.Struct({
    label: inboxOptionSchema.fields.label,
    detail: inboxOptionSchema.fields.detail,
    media: EffectSchema.optionalKey(
      EffectSchema.Array(media).check(
        EffectSchema.isMinLength(1),
        EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_POSTED_OPTION_MEDIA),
      ),
    ),
  });

  return EffectSchema.Union([
    EffectSchema.Struct({
      type: DECIDE_FIELDS.type,
      options: EffectSchema.Array(option).check(
        EffectSchema.isMinLength(2),
        EffectSchema.isMaxLength(INBOX_BOUNDS.MAX_OPTIONS),
      ),
      multiple: DECIDE_FIELDS.multiple,
      recommended: EffectSchema.optionalKey(recommendedInputSchema),
    }),
    EffectSchema.Struct(DO_FIELDS),
    EffectSchema.Struct(answerFields(field)),
  ]);
}

const inboxAskInputSchema = askInputSchema(pageVersionNumberSchema, inboxFieldInputSchema);

export type InboxAskInput = typeof inboxAskInputSchema.Type;

export type InboxAskPosted = InboxAskInput | InboxSetupAsk;

export type InboxPostOptionMedia = NonNullable<
  Extract<InboxAskInput, { type: typeof INBOX_ASK.DECIDE }>["options"][number]["media"]
>[number];

export function keptInboxAsk(
  ask: InboxAskPosted,
  media: readonly (readonly InboxOptionMedia[] | undefined)[] = [],
): InboxAsk {
  if (ask.type !== INBOX_ASK.DECIDE) return ask;
  const { recommended: _recommended, options, ...rest } = ask;

  const kept = options.map(({ media: _posted, ...option }, at) => {
    const own = media[at];

    return own === undefined || own.length === 0 ? option : { ...option, media: own };
  });

  return { ...rest, options: kept, ...keptRecommendation(ask) };
}

export function optionsCarryMedia(choice: { readonly options: readonly InboxOption[] }): boolean {
  return choice.options.some((option) => (option.media ?? []).length > 0);
}

export const inboxThreadPostInputSchema = EffectSchema.Struct({
  key: inboxKeySchema,
  title: EffectSchema.optionalKey(filledText(INBOX_BOUNDS.MAX_TITLE_CHARS)),
  body: filledText(INBOX_BOUNDS.MAX_MESSAGE_CHARS),
  to: EffectSchema.optionalKey(filledText(INBOX_BOUNDS.MAX_ADDRESSEE_CHARS)),
  ask: EffectSchema.optionalKey(inboxAskInputSchema),
  replaces: EffectSchema.optionalKey(inboxKeySchema),
});

export type InboxThreadPostInput = typeof inboxThreadPostInputSchema.Type;

export const inboxThreadPostReadSchema = EffectSchema.Struct({
  ...inboxThreadPostInputSchema.fields,
  ask: EffectSchema.optionalKey(
    askInputSchema(EffectSchema.optionalKey(pageVersionNumberSchema), inboxFieldSchema),
  ),
});

export type InboxThreadPostRead = typeof inboxThreadPostReadSchema.Type;

export type InboxAskRead = NonNullable<InboxThreadPostRead["ask"]>;

export const inboxWithdrawInputSchema = EffectSchema.Struct({
  key: inboxKeySchema,
  reason: filledText(INBOX_BOUNDS.MAX_REASON_CHARS),
});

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

type InboxAnswerFile = typeof inboxAnswerFileSchema.Type;

interface InboxFileRow {
  readonly attachmentId: string;
  readonly name: string;
  readonly mediaType: string;
  readonly width?: number | null | undefined;
  readonly height?: number | null | undefined;
  readonly marks?: readonly RecordingMark[] | null | undefined;
  readonly comparison?: RecordingComparisonWire | null | undefined;
}

export function inboxFileOfRow(row: InboxFileRow): InboxAnswerFile {
  const { attachmentId, name, mediaType, width, height, marks, comparison } = row;

  return {
    attachmentId,
    name,
    mediaType,
    ...(width === undefined || width === null || height === undefined || height === null
      ? undefined
      : { width, height }),
    ...(marks === undefined || marks === null || marks.length === 0 ? undefined : { marks }),
    ...(comparison === undefined || comparison === null ? undefined : { comparison }),
  };
}

export const INBOX_MESSAGE_AUTHOR = {
  MEMBER: "member",
  AGENT: "agent",
} as const;

export type InboxMessageAuthor = (typeof INBOX_MESSAGE_AUTHOR)[keyof typeof INBOX_MESSAGE_AUTHOR];

export function inboxThreadOrder(
  one: { readonly createdAt: number; readonly id: string },
  other: { readonly createdAt: number; readonly id: string },
): number {
  if (one.createdAt !== other.createdAt) return one.createdAt - other.createdAt;

  return one.id < other.id ? -1 : one.id > other.id ? 1 : 0;
}

export function inboxThreadRunStart<Message extends { readonly id: string }>(
  thread: readonly Message[],
): Message | undefined {
  return thread.length > INBOX_BOUNDS.MAX_MESSAGES_READ
    ? thread[thread.length - INBOX_BOUNDS.MAX_MESSAGES_READ]
    : undefined;
}

export function inboxThreadJoined<
  Message extends { readonly createdAt: number; readonly id: string },
>(held: readonly Message[], more: readonly Message[]): readonly Message[] {
  const ids = new Set(held.map((message) => message.id));

  return [...held, ...more.filter((message) => !ids.has(message.id))].toSorted(inboxThreadOrder);
}

export function inboxThreadWithOlder<
  Message extends { readonly createdAt: number; readonly id: string },
>(thread: readonly Message[], older: readonly Message[]): readonly Message[] {
  return older.length === 0 ? thread : inboxThreadJoined(thread, older);
}

export function inboxThreadLetGo<
  Message extends { readonly createdAt: number; readonly id: string },
>(was: readonly Message[], thread: readonly Message[]): readonly Message[] | undefined {
  const start = inboxThreadRunStart(thread);

  if (start === undefined) return [];
  const carried = new Set(thread.map((message) => message.id));
  const wasStart = inboxThreadRunStart(was);
  const wasRun = wasStart === undefined ? 0 : was.length - INBOX_BOUNDS.MAX_MESSAGES_READ;

  const unpinned = was.slice(0, wasRun).some((message) => !carried.has(message.id));

  if (unpinned || !was.some((message) => message.id === start.id)) return undefined;

  return was
    .slice(wasRun)
    .filter((message) => !carried.has(message.id) && inboxThreadOrder(message, start) < 0);
}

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

export function addressedToOf(row: {
  readonly addresseeId?: string | null | undefined;
  readonly addresseeName?: string | null | undefined;
}): Pick<InboxMessage, "addressedTo"> | undefined {
  const { addresseeId, addresseeName } = row;

  return addresseeId == null || addresseeName == null
    ? undefined
    : { addressedTo: { userId: addresseeId, name: addresseeName } };
}

export const inboxThreadOlderSchema = EffectSchema.Struct({
  top: EffectSchema.optionalKey(EffectSchema.String),
  messages: EffectSchema.Array(inboxMessageSchema),
  next: EffectSchema.optionalKey(EffectSchema.String),
});

export type InboxThreadOlder = typeof inboxThreadOlderSchema.Type;

export interface InboxThreadOlderDrawn {
  readonly messages: readonly InboxMessage[];
  readonly before: string | undefined;
  readonly joined: boolean;
}

const NO_OLDER_MESSAGES: readonly InboxMessage[] = [];

function inboxThreadOlderJoins(older: InboxThreadOlder, thread: readonly InboxMessage[]): boolean {
  const { top } = older;

  if (top === undefined || inboxThreadRunStart(thread) === undefined) return false;
  const run = thread.slice(thread.length - INBOX_BOUNDS.MAX_MESSAGES_READ);

  if (!run.some((message) => message.id === top)) return false;
  const carried = new Set(thread.map((message) => message.id));

  return !older.messages.some(
    (message) => message.ask?.status === INBOX_ASK_STATUS.OPEN && !carried.has(message.id),
  );
}

export function inboxThreadOlderDrawn(
  older: InboxThreadOlder | undefined,
  thread: readonly InboxMessage[],
): InboxThreadOlderDrawn {
  const start = inboxThreadRunStart(thread);

  if (start === undefined) return { messages: NO_OLDER_MESSAGES, before: undefined, joined: false };

  if (older !== undefined && inboxThreadOlderJoins(older, thread)) {
    return { messages: older.messages, before: older.next, joined: true };
  }

  return { messages: NO_OLDER_MESSAGES, before: start.id, joined: false };
}

export function inboxThreadOlderOrReading(
  older: InboxThreadOlder | undefined,
  reading: string | undefined,
): InboxThreadOlder | undefined {
  if (older?.top !== undefined || reading === undefined) return older;

  return { top: reading, messages: NO_OLDER_MESSAGES };
}

export interface InboxThreadSlide {
  readonly from: string;
  readonly top: string;
  readonly messages: readonly InboxMessage[];
}

export function inboxThreadOlderSlidOn(
  older: InboxThreadOlder | undefined,
  slide: InboxThreadSlide,
): InboxThreadOlder | undefined {
  if (older === undefined || older.top !== slide.from) return undefined;

  return { ...older, top: slide.top, messages: inboxThreadJoined(older.messages, slide.messages) };
}

export function inboxThreadSlideOf(
  older: InboxThreadOlder | undefined,
  was: readonly InboxMessage[],
  thread: readonly InboxMessage[],
): InboxThreadSlide | undefined {
  const start = inboxThreadRunStart(thread);
  const from = older?.top;

  if (older === undefined || from === undefined || start === undefined) return undefined;

  if (!inboxThreadOlderJoins(older, was) || inboxThreadOlderJoins(older, thread)) return undefined;
  const left = inboxThreadLetGo(was, thread);

  if (left === undefined) return undefined;
  const slide = { from, top: start.id, messages: left };
  const slid = inboxThreadOlderSlidOn(older, slide);

  return slid !== undefined && inboxThreadOlderJoins(slid, thread) ? slide : undefined;
}

export interface InboxThreadSlides {
  readonly froms: readonly string[];
  readonly top: string;
  readonly messages: readonly InboxMessage[];
}

function inboxThreadSlidesWith(
  slides: InboxThreadSlides | undefined,
  slide: InboxThreadSlide,
): InboxThreadSlides {
  return {
    froms: [...(slides?.froms ?? []), slide.from],
    top: slide.top,
    messages: inboxThreadJoined(slides?.messages ?? [], slide.messages),
  };
}

export function inboxThreadOlderWithSlides(
  older: InboxThreadOlder | undefined,
  slides: InboxThreadSlides | undefined,
): InboxThreadOlder | undefined {
  const top = older?.top;

  if (older === undefined || top === undefined || slides === undefined) return older;

  if (!slides.froms.includes(top)) return older;

  return {
    ...older,
    top: slides.top,
    messages: inboxThreadJoined(older.messages, slides.messages),
  };
}

export interface InboxThreadSeen {
  readonly itemId: string | undefined;
  readonly thread: readonly InboxMessage[];
  readonly slides: InboxThreadSlides | undefined;
}

export function inboxThreadSeen(
  seen: InboxThreadSeen,
  itemId: string | undefined,
  thread: readonly InboxMessage[],
  older: InboxThreadOlder | undefined,
  reading: string | undefined,
): InboxThreadSeen {
  if (seen.itemId === itemId && seen.thread === thread) return seen;
  const slides = seen.itemId === itemId ? seen.slides : undefined;
  const base = inboxThreadOlderOrReading(inboxThreadOlderWithSlides(older, slides), reading);
  const slide = seen.itemId === itemId ? inboxThreadSlideOf(base, seen.thread, thread) : undefined;

  return {
    itemId,
    thread,
    slides: slide === undefined ? slides : inboxThreadSlidesWith(slides, slide),
  };
}

export const INBOX_PRIORITY_TIER = {
  NOW: "now",
  NEXT: "next",
  LATER: "later",
} as const;

export type InboxPriorityTier = (typeof INBOX_PRIORITY_TIER)[keyof typeof INBOX_PRIORITY_TIER];

export const inboxPrioritySchema = EffectSchema.Struct({
  rankingId: wireUuidSchema,
  rankedAt: countedNumber,
  position: countedNumber,
  tier: literalsReadingUnknown(Object.values(INBOX_PRIORITY_TIER), INBOX_PRIORITY_TIER.LATER),
  reason: EffectSchema.String,
  why: EffectSchema.optionalKey(EffectSchema.String),
  bundle: EffectSchema.optionalKey(EffectSchema.String),
});

export type InboxPriority = typeof inboxPrioritySchema.Type;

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
  priority: optionalReadingUnknown(inboxPrioritySchema),
});

export type InboxItem = typeof inboxItemSchema.Type;

export type InboxPerson = NonNullable<InboxItem["startedBy"]>;

export interface InboxAsking {
  readonly message: InboxMessage;
  readonly ask: InboxReadAsk;
}

export function openAskOf(thread: readonly InboxMessage[]): InboxAsking | undefined {
  const message = thread.findLast((each) => each.ask?.status === INBOX_ASK_STATUS.OPEN);

  return message?.ask === undefined ? undefined : { message, ask: message.ask };
}

export function inboxWaitsOn(
  item: Pick<InboxItem, "waitsOn" | "startedBy">,
): InboxPerson | undefined {
  return item.waitsOn ?? item.startedBy;
}

export function inboxAddressedTo(
  item: Pick<InboxItem, "addressed" | "waitsOn">,
): InboxPerson | undefined {
  return item.addressed === true ? item.waitsOn : undefined;
}

export const INBOX_CURSOR_START = "0";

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

const INBOX_ANSWER_LEAD = "Thread answer";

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

export const INBOX_CLOSE_LEAD = "Thread closed";

export function inboxClosedMessage(item: Pick<InboxItem, "key" | "title">, note = ""): string {
  const title = item.title.replace(/\s+/gu, " ").trim();
  const header = `${INBOX_CLOSE_LEAD} on "${title}" (key ${item.key}): Resolved without an answer.`;

  return note.trim() === "" ? header : `${header}\n\n${note.trim()}`;
}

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

const STARTED_TITLE_CHARS = 60;

const STARTED_TITLE_FALLBACK = "Untitled item";

const THEMATIC_BREAK = /^\s*([-*_])(?:[ \t]*\1){2,}\s*$/u;

const LINE_LEAD = /^\s*(?:#{1,6}|>+|[-*+]|\d+[.)])\s+/u;

const LONE_MARKS = /[*`~]/gu;

const EDGE_UNDERSCORES = /(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu;

const FILE_SLOT = "\uE000";

const FILE_SLOTS = /\uE000/gu;

const CUT_MARK = "…";

function noTitleLine(line: string): boolean {
  return fenceOpened(line.trimStart()) !== undefined || THEMATIC_BREAK.test(line);
}

function plainMarks(words: string): string {
  return words.replace(LONE_MARKS, "").replace(EDGE_UNDERSCORES, "").replace(/\s+/gu, " ");
}

function plainLine(line: string): string {
  if (noTitleLine(line)) return "";

  return plainMarks(linkLabels(line.replace(/!\[/gu, "[")).replace(LINE_LEAD, "")).trim();
}

function shortTitle(words: string): string {
  if (words.length <= STARTED_TITLE_CHARS) return words;
  const cut = words.slice(0, STARTED_TITLE_CHARS);
  const space = cut.lastIndexOf(" ");

  return `${(space > STARTED_TITLE_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd()}${CUT_MARK}`;
}

interface SlottedLine {
  readonly line: string;
  readonly names: readonly string[];
}

function namedSlots(line: string, names: readonly string[]): string {
  let at = 0;

  return line.replace(FILE_SLOTS, () => {
    const name = names[at] ?? "";

    at += 1;

    return name;
  });
}

function startLine(text: string): SlottedLine | undefined {
  const plain = text.replaceAll(FILE_SLOT, "");
  const links = linkSpans(plain);
  const names: string[] = [];
  let slotted = "";
  let from = 0;

  for (const marker of fileMarkers(plain)) {
    if (links.some((link) => marker.start >= link.start && marker.start < link.end)) continue;
    slotted += plain.slice(from, marker.start) + FILE_SLOT;
    names.push(marker.name);
    from = marker.end;
  }

  let seen = 0;

  for (const line of unescapedMarkers(slotted + plain.slice(from)).split("\n")) {
    const count = line.match(FILE_SLOTS)?.length ?? 0;
    const own = names.slice(seen, seen + count);

    seen += count;

    if (plainLine(namedSlots(line, own)) !== "") {
      return { line, names: own };
    }
  }

  return undefined;
}

interface StartTitleFile {
  readonly name?: string | undefined;
  readonly mediaType: string;
}

interface StartTitleRequest {
  readonly title?: string | undefined;
  readonly text: string;
  readonly attachments?: readonly StartTitleFile[] | undefined;
}

function namedFile(request: StartTitleRequest): StartTitleFile | undefined {
  return request.attachments?.find((each) => each.name !== undefined && each.name !== "");
}

export function inboxStartTitle(request: StartTitleRequest): string {
  if (request.title !== undefined) return request.title;

  const line = markersAsNames(request.text)
    .split("\n")
    .map(plainLine)
    .find((each) => each !== "");

  return shortTitle(line ?? namedFile(request)?.name ?? STARTED_TITLE_FALLBACK);
}

export const START_TITLE_PIECE = {
  ...LINK_PIECE,
  FILE: "file",
} as const;

export type StartTitlePiece =
  | LinkPiece
  | {
      readonly kind: typeof START_TITLE_PIECE.FILE;
      readonly name: string;
      readonly file: string;
      readonly mediaType: string | undefined;
    };

function pieceLength(piece: StartTitlePiece): number {
  return piece.kind === START_TITLE_PIECE.WORDS ? piece.words.length : piece.name.length;
}

function cutName(name: string, room: number): string {
  return `${name.slice(0, Math.max(room - CUT_MARK.length, 1)).trimEnd()}${CUT_MARK}`;
}

function cutChip(piece: Exclude<StartTitlePiece, { readonly kind: "words" }>, room: number) {
  if (piece.kind === START_TITLE_PIECE.FILE) return { ...piece, name: cutName(piece.name, room) };

  const name = cutName(piece.name, room);

  return { ...piece, name, label: piece.label === piece.target ? piece.label : name };
}

function cutPieces(pieces: readonly StartTitlePiece[]): readonly StartTitlePiece[] {
  const kept: StartTitlePiece[] = [];
  let room = STARTED_TITLE_CHARS;

  for (const piece of pieces) {
    if (pieceLength(piece) <= room) {
      kept.push(piece);
      room -= pieceLength(piece);
      continue;
    }

    if (piece.kind === START_TITLE_PIECE.WORDS) {
      const cut = piece.words.slice(0, room);
      const space = cut.lastIndexOf(" ");
      const said = (space > room / 2 ? cut.slice(0, space) : cut).trimEnd();

      kept.push({ kind: START_TITLE_PIECE.WORDS, words: `${said}${CUT_MARK}` });

      return kept;
    }

    if (kept.length === 0) return [cutChip(piece, room)];
    const before = kept.at(-1);

    if (before?.kind === START_TITLE_PIECE.WORDS) {
      kept[kept.length - 1] = { ...before, words: `${before.words.trimEnd()}${CUT_MARK}` };
    } else kept.push({ kind: START_TITLE_PIECE.WORDS, words: CUT_MARK });

    return kept;
  }

  return kept;
}

function slotPieces(
  words: string,
  names: readonly string[],
  from: number,
  mediaType: (name: string) => string | undefined,
): StartTitlePiece[] {
  const pieces: StartTitlePiece[] = [];

  words.split(FILE_SLOT).forEach((said, at) => {
    if (at > 0) {
      const name = names[from + at - 1] ?? "";

      pieces.push({ kind: START_TITLE_PIECE.FILE, name, file: name, mediaType: mediaType(name) });
    }

    if (said !== "") pieces.push({ kind: START_TITLE_PIECE.WORDS, words: said });
  });

  return pieces;
}

function trimmedPieces(pieces: readonly StartTitlePiece[]): readonly StartTitlePiece[] {
  const last = pieces.length - 1;

  return pieces.flatMap((piece, at): readonly StartTitlePiece[] => {
    if (piece.kind !== START_TITLE_PIECE.WORDS) return [piece];
    const started = at === 0 ? piece.words.trimStart() : piece.words;
    const words = at === last ? started.trimEnd() : started;

    return words === "" ? [] : [{ ...piece, words }];
  });
}

function plainLink(piece: Extract<LinkPiece, { readonly kind: "link" }>): LinkPiece {
  if (piece.label === piece.target) return piece;

  return { ...piece, label: plainMarks(piece.label).trim(), name: plainMarks(piece.name).trim() };
}

export function inboxStartTitlePieces(
  request: Omit<StartTitleRequest, "title">,
): readonly StartTitlePiece[] {
  const start = startLine(request.text);

  if (start === undefined) {
    const file = namedFile(request);

    return file?.name === undefined
      ? [{ kind: START_TITLE_PIECE.WORDS, words: STARTED_TITLE_FALLBACK }]
      : cutPieces([
          {
            kind: START_TITLE_PIECE.FILE,
            name: file.name,
            file: file.name,
            mediaType: file.mediaType,
          },
        ]);
  }

  const mediaType = (name: string) =>
    request.attachments?.find((each) => each.name === name)?.mediaType;

  const line = start.line.replace(LINE_LEAD, "");
  let slot = 0;

  const pieces = linkPieces(line).flatMap((piece): StartTitlePiece[] => {
    if (piece.kind === LINK_PIECE.LINK) return [plainLink(piece)];
    const from = slot;

    slot += piece.words.split(FILE_SLOT).length - 1;

    return slotPieces(plainMarks(piece.words), start.names, from, mediaType);
  });

  return cutPieces(trimmedPieces(pieces));
}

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

const INBOX_MESSAGE_LEAD = "Thread message";

export function inboxThreadMessage(item: Pick<InboxItem, "key" | "title">, text: string): string {
  const title = item.title.replace(/\s+/gu, " ").trim();
  const header = `${INBOX_MESSAGE_LEAD} on "${title}" (key ${item.key}):`;

  return text.trim() === "" ? header : `${header}\n\n${text.trim()}`;
}

const THREAD_LINE_LEAD = {
  [THREAD_LINE_EVENT.MESSAGE]: INBOX_MESSAGE_LEAD,
  [THREAD_LINE_EVENT.ANSWER]: INBOX_ANSWER_LEAD,
  [THREAD_LINE_EVENT.CLOSE]: INBOX_CLOSE_LEAD,
} as const;

const KEY_OPENS = '" (key ';

const KEY_CLOSES = "):";

const PARAGRAPH = "\n\n";

export function threadLineWords(text: string, event: ThreadLineMetadata["event"]): string {
  const cut = text.indexOf(PARAGRAPH);
  const head = cut === -1 ? text : text.slice(0, cut);
  const rest = cut === -1 ? "" : text.slice(cut + PARAGRAPH.length);

  if (event !== THREAD_LINE_EVENT.ANSWER) return rest.trim();
  const key = head.lastIndexOf(KEY_OPENS);
  const close = key === -1 ? -1 : head.indexOf(KEY_CLOSES, key + KEY_OPENS.length);
  const did = close === -1 ? head : head.slice(close + KEY_CLOSES.length).trim();

  return [did, rest.trim()].filter((part) => part !== "").join(PARAGRAPH);
}

export function threadLineTitle(
  text: string,
  event: ThreadLineMetadata["event"],
): string | undefined {
  const opens = `${THREAD_LINE_LEAD[event]} on "`;
  const cut = text.indexOf(PARAGRAPH);
  const head = cut === -1 ? text : text.slice(0, cut);
  const key = head.lastIndexOf(KEY_OPENS);

  if (!head.startsWith(opens) || key < opens.length) return undefined;
  const title = head.slice(opens.length, key);

  return title === "" ? undefined : title;
}

export function fieldValueWords(value: InboxFieldValue): string {
  if (isWireBoolean(value)) return value ? "yes" : "no";

  return String(value);
}

function valueLines(values: InboxFormValues): string {
  return values.map(({ label, value }) => `- ${label}: ${fieldValueWords(value)}`).join("\n");
}

interface AnsweredPick {
  readonly label: string;
  readonly recommended: boolean;
}

interface AnsweredStep {
  readonly words: string;
  readonly ticked: boolean;
}

export interface AnsweredAsk {
  readonly reply: InboxReplyKind;
  readonly picks: readonly AnsweredPick[];
  readonly values: InboxFormValues;
  readonly steps: readonly AnsweredStep[];
  readonly ticked: number;
  readonly total: number | undefined;
}

interface AnswerParts {
  readonly reply: InboxReplyKind;
  readonly choices?: readonly string[] | undefined;
  readonly values?: InboxFormValues | undefined;
  readonly steps?: readonly number[] | undefined;
}

interface AskAnswered {
  readonly type: string;
  readonly options?: readonly { readonly label: string }[];
  readonly recommended?: string;
  readonly recommendations?: readonly string[];
  readonly steps?: readonly string[];
}

function askSteps(ask: AskAnswered | undefined): readonly string[] {
  return ask === undefined || !("steps" in ask) ? [] : (ask.steps ?? []);
}

export function answeredAsk(ask: AskAnswered | undefined, answers: AnswerParts): AnsweredAsk {
  const recommended = ask !== undefined && "options" in ask ? recommendedLabels(ask) : [];
  const ticked = new Set(answers.steps ?? []);
  const steps = askSteps(ask);

  return {
    reply: answers.reply,
    picks: (answers.choices ?? []).map((label) => ({
      label,
      recommended: recommended.includes(label),
    })),
    values: answers.values ?? [],
    steps: steps.map((words, at) => ({ words, ticked: ticked.has(at) })),
    ticked: ticked.size,
    total: steps.length === 0 ? undefined : steps.length,
  };
}

export function threadAnswered(
  thread: readonly InboxMessage[],
  answers: InboxAnswers,
): AnsweredAsk {
  return answeredAsk(thread.find((message) => message.id === answers.ask)?.ask, answers);
}

function stepsWord(count: number): string {
  return count === 1 ? "step" : "steps";
}

function tickedWords({ ticked, total }: AnsweredAsk): string {
  return total === undefined
    ? `Ticked ${ticked} ${stepsWord(ticked)}`
    : `Ticked ${ticked} of ${total} ${stepsWord(total)}`;
}

function notDoneWords(answered: AnsweredAsk): string {
  if (answered.ticked > 0) return tickedWords(answered);

  return answered.total === undefined
    ? "Not done"
    : `Ticked none of ${answered.total} ${stepsWord(answered.total)}`;
}

export function answerWords(answered: AnsweredAsk): string {
  switch (answered.reply) {
    case INBOX_REPLY.CHOSE:
      return answered.picks.length === 0
        ? `Chose ${NONE_OF_THESE.toLowerCase()}`
        : `Chose ${answered.picks.map((pick) => `"${pick.label}"`).join(", ")}`;
    case INBOX_REPLY.APPROVED:
      return "Approved";
    case INBOX_REPLY.DECLINED:
      return "Declined";
    case INBOX_REPLY.ANSWERED:
      return answered.ticked === 0 ? "Answered in their own words" : tickedWords(answered);
    case INBOX_REPLY.DONE:
      return "Done";
    case INBOX_REPLY.NOT_DONE:
      return notDoneWords(answered);
    case INBOX_REPLY.SUBMITTED:
      return "Filled in the form";
    case INBOX_REPLY.ACKNOWLEDGED:
      return "Acknowledged";
  }
}

export function answerCopyWords(answered: AnsweredAsk, note: string): string {
  return [`${answerWords(answered)}.`, valueLines(answered.values), note.trim()]
    .filter((part) => part !== "")
    .join("\n\n");
}

type AnswerFiles = readonly (AgentAttachment | InboxAnswerFile)[];

export function inboxAnswerHeard(
  item: Pick<InboxItem, "needsReply">,
  reply: InboxReply,
  files: AnswerFiles = [],
): boolean {
  return item.needsReply || (reply.note ?? "").trim() !== "" || files.length > 0;
}

export interface InboxTodoTicks {
  readonly steps: readonly string[];
  readonly ticked: readonly number[];
}

function replyAnswered(reply: InboxReply, todo: InboxTodoTicks | undefined): AnsweredAsk {
  return answeredAsk(todo === undefined ? undefined : { type: INBOX_ASK.DO, steps: todo.steps }, {
    reply: reply.reply,
    choices: reply.choices,
    values: reply.values,
    steps: todo?.ticked,
  });
}

function checklistLines(todo: InboxTodoTicks | undefined): string {
  if (todo === undefined) return "";
  const ticked = new Set(todo.ticked);

  return todo.steps
    .map((step, at) => `- [${ticked.has(at) ? "x" : " "}] ${step.replace(/\s+/gu, " ").trim()}`)
    .join("\n");
}

export function inboxTodoTicks(
  item: Pick<InboxItem, "thread">,
  answers: InboxAnswers,
  answered?: InboxAsk,
): InboxTodoTicks | undefined {
  const ask = answered ?? (item.thread ?? []).find((message) => message.id === answers.ask)?.ask;

  if (ask?.type !== INBOX_ASK.DO || !("steps" in ask)) return undefined;
  const steps = ask.steps;

  return steps.length === 0 ? undefined : { steps, ticked: answers.steps ?? [] };
}

function answerLines(header: string, reply: InboxReply, todo: InboxTodoTicks | undefined): string {
  const checklist = checklistLines(todo);
  const values = reply.values === undefined ? "" : valueLines(reply.values);
  const note = reply.note?.trim() ?? "";

  return [header, checklist, values, note].filter((part) => part !== "").join("\n\n");
}

export function inboxHeardMessage(item: Pick<InboxItem, "key" | "title">, heard: string): string {
  const title = item.title.replace(/\s+/gu, " ").trim();

  return `${INBOX_ANSWER_LEAD} on "${title}" (key ${item.key}): ${heard}.`;
}

export function inboxAnswerMessage(
  item: Pick<InboxItem, "key" | "title">,
  reply: InboxReply,
  todo?: InboxTodoTicks,
): string {
  return answerLines(inboxHeardMessage(item, answerWords(replyAnswered(reply, todo))), reply, todo);
}

export function chatAnswerMessage(
  item: Pick<InboxItem, "title">,
  reply: InboxReply,
  todo?: InboxTodoTicks,
): string {
  const title = item.title.replace(/\s+/gu, " ").trim();

  return answerLines(
    `Answering your ask "${title}": ${answerWords(replyAnswered(reply, todo))}.`,
    reply,
    todo,
  );
}

export function chatClosedMessage(item: Pick<InboxItem, "title">, note: string): string {
  const title = item.title.replace(/\s+/gu, " ").trim();
  const header = `Resolved your ask "${title}" without an answer.`;

  return note.trim() === "" ? header : `${header}\n\n${note.trim()}`;
}

function fieldTakes(field: InboxField, value: InboxFieldValue): boolean {
  switch (field.type) {
    case INBOX_FIELD.TEXT:
      return isWireString(value);
    case INBOX_FIELD.NUMBER:
      return isWireNumber(value) && Number.isFinite(value);
    case INBOX_FIELD.SELECT:
      return isWireString(value) && (field.options ?? []).includes(value);
    case INBOX_FIELD.BOOLEAN:
      return isWireBoolean(value);
  }
}

function filled(value: InboxFieldValue): boolean {
  return !isWireString(value) || value.trim() !== "";
}

const REQUIRED_EMPTY = "A required field of the form is empty.";

function formRefusal(
  form: Pick<InboxForm, "fields">,
  values: InboxFormValues | undefined,
  said: boolean,
): string | undefined {
  const given = new Map((values ?? []).map(({ label, value }) => [label, value]));

  if (given.size !== (values ?? []).length) return "A value names a field twice.";
  const fields = new Map(form.fields.map((field) => [field.label, field]));

  for (const [label, value] of given) {
    const field = fields.get(label);

    if (field === undefined) return "A value names no field of the form.";

    if (!fieldTakes(field, value)) return "A value is not of its field's type.";

    if (field.required === true && !filled(value)) return REQUIRED_EMPTY;
  }

  if (said || [...given.values()].some(filled)) return undefined;

  for (const field of form.fields) {
    const value = given.get(field.label);

    if (field.required === true && value === undefined) return REQUIRED_EMPTY;
  }

  return undefined;
}

function saysAny(words: string, files: AnswerFiles): boolean {
  return words.trim() !== "" || files.length > 0;
}

function choiceRefusal(
  choice: Pick<InboxChoice, "options" | "multiple">,
  choices: readonly string[] | undefined,
): string | undefined {
  const picked = choices ?? [];

  if (picked.length === 0) return optionsCarryMedia(choice) ? undefined : "A pick names no option.";

  if (picked.length > 1 && choice.multiple !== true) return "The choice takes one option.";

  if (new Set(picked).size !== picked.length) return "A pick names an option twice.";
  const offered = new Set(choice.options.map((option) => option.label));

  if (!picked.every((label) => offered.has(label))) return "The pick names no option of the item.";

  return undefined;
}

function ownWordsRefusal(words: string, files: AnswerFiles): string | undefined {
  if (!saysAny(words, files)) {
    return "An answer in the developer's own words needs words or a file.";
  }

  return undefined;
}

const NOT_TAKEN = "The ask does not take that answer.";

const SETUP_TAKES_NO_WORDS = "A setup card takes no words.";

function setupTakes(ask: InboxSetupAsk, reply: InboxReplyKind): boolean {
  return (
    reply === INBOX_REPLY.DECLINED ||
    (reply === INBOX_REPLY.APPROVED && ask.card === SETUP_CARD.CONFIRM)
  );
}

function stepsRefusal(
  ask: Extract<InboxAsk, { type: typeof INBOX_ASK.DO }>,
  answers: InboxAnswers,
): string | undefined {
  const ticked = answers.steps ?? [];

  if (new Set(ticked).size !== ticked.length) return "A step is ticked twice.";

  if (!ticked.every((step) => step < ask.steps.length)) return "A tick names no step of the ask.";

  if (answers.reply === INBOX_REPLY.DONE && ticked.length !== ask.steps.length) {
    return "Done needs every step ticked.";
  }

  return undefined;
}

export function inboxAnswersRefusal(
  ask: InboxAsk,
  answers: InboxAnswers,
  words: string,
  files: AnswerFiles = [],
): string | undefined {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      if (answers.reply === INBOX_REPLY.CHOSE) return choiceRefusal(ask, answers.choices);

      if (answers.reply === INBOX_REPLY.ANSWERED) return ownWordsRefusal(words, files);

      return NOT_TAKEN;
    case INBOX_ASK.DO:
      if (answers.reply === INBOX_REPLY.DONE || answers.reply === INBOX_REPLY.NOT_DONE) {
        return stepsRefusal(ask, answers);
      }

      if (answers.reply !== INBOX_REPLY.ANSWERED) return NOT_TAKEN;

      return (answers.steps ?? []).length > 0
        ? stepsRefusal(ask, answers)
        : ownWordsRefusal(words, files);
    case INBOX_ASK.ANSWER:
      if (answers.reply === INBOX_REPLY.ANSWERED) return ownWordsRefusal(words, files);

      return ask.fields !== undefined && answers.reply === INBOX_REPLY.SUBMITTED
        ? formRefusal({ fields: ask.fields }, answers.values, saysAny(words, files))
        : NOT_TAKEN;
    case INBOX_ASK.SETUP:
      if (!setupTakes(ask, answers.reply)) return NOT_TAKEN;

      return answers.values !== undefined || answers.choices !== undefined || saysAny(words, files)
        ? SETUP_TAKES_NO_WORDS
        : undefined;
  }
}

export function setupSettleRefusal(ask: InboxAsk, answers: InboxAnswers): string | undefined {
  return ask.type === INBOX_ASK.SETUP && answers.reply === INBOX_REPLY.DONE ? undefined : NOT_TAKEN;
}

export function inboxAnswersReply(answers: InboxAnswers, words: string): InboxReply {
  const note = words.trim();

  return {
    reply: answers.reply,
    ...(answers.choices === undefined ? undefined : { choices: answers.choices }),
    ...(answers.values === undefined ? undefined : { values: answers.values }),
    ...(note === "" ? undefined : { note }),
  };
}

export function knownAsk(ask: InboxReadAsk): InboxAsk | undefined {
  const {
    status: _status,
    withdrawnReason: _reason,
    withdrawnAt: _at,
    withdrawnBy: _by,
    withdrawnNote: _note,
    ...kept
  } = ask;

  return EffectSchema.is(inboxAskSchema)(kept) ? kept : undefined;
}

export interface InboxAskStanding {
  readonly status: InboxStatus;
  readonly openAskMessageId: string | null;
  readonly closedReason: string | null;
}

export function standingAsk(
  ask: InboxReadAsk,
  messageId: string,
  item: InboxAskStanding,
): InboxReadAsk {
  if (ask.status !== INBOX_ASK_STATUS.OPEN) return ask;
  const replaced = { ...ask, status: INBOX_ASK_STATUS.REPLACED };

  if (messageId !== item.openAskMessageId) return replaced;

  switch (item.status) {
    case INBOX_STATUS.OPEN:
      return ask;
    case INBOX_STATUS.ANSWERED:
      return { ...ask, status: INBOX_ASK_STATUS.ANSWERED };
    case INBOX_STATUS.CLOSED:
      return item.closedReason === null
        ? { ...ask, status: INBOX_ASK_STATUS.WITHDRAWN }
        : { ...ask, status: INBOX_ASK_STATUS.WITHDRAWN, withdrawnReason: item.closedReason };
  }
}
