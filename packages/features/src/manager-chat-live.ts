import { literalsOrNullReadingUnknown, literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema, Equal, Struct } from "effect";
import { AGENT_BOUNDS, type UploadedAttachment } from "./agent-wire.js";
import { refuses } from "./contract/base.js";
import { inboxOfLiveRows, SCOPE_INBOX_PARTS } from "./inbox-live.js";
import {
  type InboxAnswers,
  type InboxItem,
  inboxAnswersSchema,
  inboxItemSchema,
} from "./inbox-wire.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { recordingComparisonSchema, recordingMarksReadSchema } from "./recording-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import type { SlackEmoji, SlackEmojiIndex } from "./slack-emoji.js";
import { trimmedText } from "./text-schema.js";
import { writeViaRowFields } from "./write-via.js";

export const MANAGER_CHAT_AUTHOR = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type ManagerChatAuthor = (typeof MANAGER_CHAT_AUTHOR)[keyof typeof MANAGER_CHAT_AUTHOR];

export const MANAGER_CHAT_INTENT = {
  ASK: "ask",
  ANSWER: "answer",
  RESULT: "result",
  ALERT: "alert",
  QUIET: "quiet",
} as const;

export type ManagerChatIntent = (typeof MANAGER_CHAT_INTENT)[keyof typeof MANAGER_CHAT_INTENT];

export const managerChatIntentSchema = EffectSchema.Literals(Object.values(MANAGER_CHAT_INTENT));

export const managerChatIntentRowField = {
  intent: EffectSchema.optionalKey(
    literalsOrNullReadingUnknown(Object.values(MANAGER_CHAT_INTENT)),
  ),
};

export const MANAGER_CHAT_REACTION = {
  THUMBS_UP: "thumbsup",
  THUMBS_DOWN: "thumbsdown",
} as const;

export type ManagerChatReaction =
  (typeof MANAGER_CHAT_REACTION)[keyof typeof MANAGER_CHAT_REACTION];

const MAX_REACTION_KIND_LENGTH = 100;

export const managerChatReactionKindSchema = EffectSchema.NonEmptyString.check(
  EffectSchema.isMaxLength(MAX_REACTION_KIND_LENGTH),
);

export const isOfferedReaction = EffectSchema.is(
  EffectSchema.Literals(Object.values(MANAGER_CHAT_REACTION)),
);

export const MANAGER_CHAT_REACTION_NAMES = 10;

const managerChatReactionCountSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  count: countedNumber,
  reacted: EffectSchema.Boolean,
  emoji: EffectSchema.optionalKey(EffectSchema.String),
  by: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  byUserIds: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
});

export type ManagerChatReactionCount = typeof managerChatReactionCountSchema.Type;

export const managerChatReactRequestSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  reacted: EffectSchema.Boolean,
});

export type ManagerChatReactRequest = typeof managerChatReactRequestSchema.Type;

export const managerChatReactAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
});

export const managerChatPinRequestSchema = EffectSchema.Struct({
  pinned: EffectSchema.Boolean,
});

export type ManagerChatPinRequest = typeof managerChatPinRequestSchema.Type;

export const managerChatPinAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export const managerChatSuggestRequestSchema = EffectSchema.Struct({});

export const managerChatSuggestAnswerSchema = EffectSchema.Struct({
  started: EffectSchema.Boolean,
});

export const managerChatEditRequestSchema = EffectSchema.Struct({
  text: EffectSchema.Trim.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_MESSAGE_CHARS)),
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  answers: EffectSchema.optionalKey(inboxAnswersSchema),
}).check(EffectSchema.makeFilter(({ text, answers }) => text !== "" || answers !== undefined));

export type ManagerChatEditRequest = typeof managerChatEditRequestSchema.Type;

export const managerChatEditAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
});

const managerChatVersionSchema = EffectSchema.Struct({
  text: EffectSchema.String,
  writtenAt: countedNumber,
});

export const managerChatVersionsAnswerSchema = EffectSchema.Struct({
  versions: EffectSchema.Array(managerChatVersionSchema),
});

export const managerChatThreadDeleteRequestSchema = EffectSchema.Struct({
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
});

export type ManagerChatThreadDeleteRequest = typeof managerChatThreadDeleteRequestSchema.Type;

export const managerChatThreadDeleteAnswerSchema = EffectSchema.Struct({
  deleted: EffectSchema.Boolean,
});

const REACTION_ORDER: readonly string[] = Object.values(MANAGER_CHAT_REACTION);

function reactionRank(kind: string): number {
  const at = REACTION_ORDER.indexOf(kind);

  return at === -1 ? REACTION_ORDER.length : at;
}

type ReactionCountBuilt = {
  -readonly [Key in keyof ManagerChatReactionCount]: ManagerChatReactionCount[Key];
};

function reactionCount(
  kind: string,
  count: number,
  reacted: boolean,
  emoji: string | undefined,
  by: readonly string[] | undefined,
  byUserIds: readonly string[] | undefined,
): ManagerChatReactionCount {
  const counted: ReactionCountBuilt = { kind, count, reacted };

  if (emoji !== undefined && emoji !== "") counted.emoji = emoji;

  if (by !== undefined) counted.by = by;

  if (byUserIds !== undefined) counted.byUserIds = byUserIds;

  return counted;
}

export function withReaction(
  reactions: readonly ManagerChatReactionCount[],
  kind: string,
  reacted: boolean,
  emoji?: string | undefined,
): readonly ManagerChatReactionCount[] {
  const held = reactions.find((reaction) => reaction.kind === kind);

  if ((held?.reacted ?? false) === reacted) return reactions;
  const count = (held?.count ?? 0) + (reacted ? 1 : -1);

  if (count <= 0) return reactions.filter((reaction) => reaction.kind !== kind);
  const shown = held?.emoji ?? emoji;
  const next = reactionCount(kind, count, reacted, shown, held?.by, held?.byUserIds);

  if (held !== undefined) return reactions.map((reaction) => (reaction === held ? next : reaction));

  return [...reactions, next].sort((a, b) => reactionRank(a.kind) - reactionRank(b.kind));
}

function reactionOf(index: SlackEmojiIndex, found: SlackEmoji | undefined): SlackEmoji | undefined {
  if (found === undefined) return undefined;
  const offered = REACTION_ORDER.find((kind) => index.byName(kind)?.emoji === found.emoji);

  return { emoji: found.emoji, name: offered ?? found.name };
}

export function reactionOfName(index: SlackEmojiIndex, name: string): SlackEmoji | undefined {
  return reactionOf(index, index.byName(name));
}

export function reactionOfEmoji(index: SlackEmojiIndex, emoji: string): SlackEmoji | undefined {
  return reactionOf(index, index.byEmoji(emoji));
}

export const MANAGER_CHAT_PAGE = 50;

export const MANAGER_CHAT_PAGING = {
  QUERY: "paging",
  TOP: "top",
} as const;

export type ManagerChatPaging = typeof MANAGER_CHAT_PAGING.TOP;

export const MANAGER_CHAT_TOP_PAGE = 30;

export const MANAGER_CHAT_THREAD_PAGE = 100;

export const MANAGER_CHAT_THREAD_REPLIERS = 8;

export const managerChatAttachmentSchema = EffectSchema.Union([
  EffectSchema.Struct({
    id: EffectSchema.String,
    mediaType: EffectSchema.String,
    name: EffectSchema.optionalKey(EffectSchema.String),
    caption: EffectSchema.optionalKey(EffectSchema.String),
    width: EffectSchema.optionalKey(EffectSchema.Number),
    height: EffectSchema.optionalKey(EffectSchema.Number),
    byteCount: EffectSchema.optionalKey(EffectSchema.Number),
    at: EffectSchema.optionalKey(EffectSchema.Number),
    marks: EffectSchema.optionalKey(recordingMarksReadSchema),
    comparison: EffectSchema.optionalKey(recordingComparisonSchema),
  }),
  EffectSchema.Struct({
    name: EffectSchema.String,
    mediaType: EffectSchema.String,
    url: EffectSchema.String,
  }),
]);

export type ManagerChatAttachment = typeof managerChatAttachmentSchema.Type;

type SendingChatFile =
  | { readonly name: string; readonly mediaType: string; readonly data: string }
  | UploadedAttachment;

export function sendingChatAttachments(
  files: readonly SendingChatFile[] | undefined,
): readonly ManagerChatAttachment[] {
  return (files ?? []).map((file) => ({
    name: file.name,
    mediaType: file.mediaType,
    url: "upload" in file ? "" : `data:${file.mediaType};base64,${file.data}`,
  }));
}

export const managerChatMessageRowFields = {
  id: EffectSchema.String,
  seq: countedNumber,
  clientKey: EffectSchema.String,
  authorKind: literalsReadingUnknown(
    Object.values(MANAGER_CHAT_AUTHOR),
    MANAGER_CHAT_AUTHOR.PERSON,
  ),
  authorUserId: EffectSchema.NullOr(EffectSchema.String),
  authorName: EffectSchema.String,
  ...writeViaRowFields,
  text: EffectSchema.String,
  attachments: EffectSchema.Array(managerChatAttachmentSchema),
  threadRoot: EffectSchema.NullOr(EffectSchema.String),
  broadcast: EffectSchema.Boolean,
  ...managerChatIntentRowField,
  turnId: EffectSchema.NullOr(EffectSchema.String),
  lineId: EffectSchema.NullOr(EffectSchema.String),
  inboxMessageId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  answers: EffectSchema.optionalKey(EffectSchema.NullOr(inboxAnswersSchema)),
  createdAt: countedNumber,
  editedAt: EffectSchema.NullOr(countedNumber),
  reactionKinds: EffectSchema.optionalKey(EffectSchema.Array(managerChatReactionKindSchema)),
  reactionCounts: EffectSchema.optionalKey(EffectSchema.Array(countedNumber)),
  reactionsReacted: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.Boolean)),
  reactionEmoji: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  reactorKinds: EffectSchema.optionalKey(EffectSchema.Array(managerChatReactionKindSchema)),
  reactorNames: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  reactorUserIds: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  pinnedAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  pinnedByName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  pinnedById: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
};

const managerChatThreadSummaryFields = {
  replyCount: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  lastReplyAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  replierKinds: EffectSchema.optionalKey(
    EffectSchema.NullOr(
      EffectSchema.Array(
        literalsReadingUnknown(Object.values(MANAGER_CHAT_AUTHOR), MANAGER_CHAT_AUTHOR.PERSON),
      ),
    ),
  ),
  replierUserIds: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.NullOr(EffectSchema.String))),
  ),
  replierNames: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  ),
  replierFirstAts: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.Array(countedNumber))),
  replierPictures: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.NullOr(EffectSchema.String))),
  ),
  askedReplyIds: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  ),
};

export const SLACK_UNSENT = {
  MANAGER: "manager",
  MEMBER: "member",
} as const;

export type SlackUnsent = (typeof SLACK_UNSENT)[keyof typeof SLACK_UNSENT];

export const slackUnsentRowField = {
  slackUnsent: EffectSchema.optionalKey(literalsOrNullReadingUnknown(Object.values(SLACK_UNSENT))),
};

export const slackMirroredField = {
  ...slackUnsentRowField,
  slackMirrored: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackWritten: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackMessageUrl: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  slackThreadUrl: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  slackAuthorPicture: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
};

const MESSAGES = liveRows({
  row: EffectSchema.Struct({
    ...managerChatMessageRowFields,
    ...managerChatThreadSummaryFields,
    ...slackMirroredField,
    settlesAsk: EffectSchema.optionalKey(EffectSchema.Boolean),
  }),
  key: "id",
  order: [["seq", ORDER.DESC]],
});

export const MANAGER_CHAT_READ = liveRead({
  name: "managerChat",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_CHAT,
  params: {
    id: LIVE_PARAM.ID,
    before: LIVE_PARAM.OPTIONAL_TEXT,
    [MANAGER_CHAT_PAGING.QUERY]: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  query: {
    [MANAGER_CHAT_PAGING.QUERY]: EffectSchema.optionalKey(
      EffectSchema.Literal(MANAGER_CHAT_PAGING.TOP),
    ),
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    messages: MESSAGES,
    askItems: { ...SCOPE_INBOX_PARTS.items, optional: true },
    askMessages: { ...SCOPE_INBOX_PARTS.messages, optional: true },
    askFiles: { ...SCOPE_INBOX_PARTS.files, optional: true },
  },
  olderParts: ["messages"],
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export const MANAGER_CHAT_THREAD_READ = liveRead({
  name: "managerChatThread",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_CHAT_THREAD,
  params: {
    id: LIVE_PARAM.ID,
    root: LIVE_PARAM.TEXT,
    before: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    messages: MESSAGES,
    root: { ...MESSAGES, optional: true },
    askItems: SCOPE_INBOX_PARTS.items,
    askMessages: SCOPE_INBOX_PARTS.messages,
    askFiles: SCOPE_INBOX_PARTS.files,
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

type ManagerChatLiveRow = LiveRowOf<typeof MESSAGES>;

type ManagerChatMessageRow = Omit<ManagerChatLiveRow, ThreadLists> &
  Partial<Pick<ManagerChatLiveRow, ThreadLists>>;

type ManagerChatReplier = (
  | { readonly kind: typeof MANAGER_CHAT_AUTHOR.AGENT; readonly name: string }
  | {
      readonly kind: typeof MANAGER_CHAT_AUTHOR.PERSON;
      readonly userId: string | null;
      readonly name: string;
      readonly picture?: string;
    }
) & { readonly firstAt: number };

export interface ManagerChatThreadSummary {
  readonly count: number;
  readonly lastAt: number | null;
  readonly repliers: readonly ManagerChatReplier[];
  readonly asked: readonly string[];
}

export type ManagerChatLiveMessage = Omit<
  ManagerChatLiveRow,
  | ReactionLists
  | ThreadLists
  | "slackThreadUrl"
  | "slackMessageUrl"
  | "slackAuthorPicture"
  | "slackUnsent"
> & {
  readonly slackUnsent?: SlackUnsent;
  readonly reactions?: readonly ManagerChatReactionCount[];
  readonly thread?: ManagerChatThreadSummary;
  readonly slackThreadUrl?: string;
  readonly slackMessageUrl?: string;
  readonly slackAuthorPicture?: string;
};

export interface ManagerChatPageView {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly before?: number;
  readonly asks?: readonly InboxItem[];
}

const managerChatReplierSchema = EffectSchema.Union([
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MANAGER_CHAT_AUTHOR.AGENT),
    name: EffectSchema.String,
    firstAt: countedNumber,
  }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(MANAGER_CHAT_AUTHOR.PERSON),
    userId: EffectSchema.NullOr(EffectSchema.String),
    name: EffectSchema.String,
    picture: EffectSchema.optionalKey(EffectSchema.String),
    firstAt: countedNumber,
  }),
]);

const managerChatThreadSummarySchema = EffectSchema.Struct({
  count: countedNumber,
  lastAt: EffectSchema.NullOr(countedNumber),
  repliers: EffectSchema.Array(managerChatReplierSchema),
  asked: EffectSchema.Array(EffectSchema.String),
});

export const managerChatLiveMessageSchema = EffectSchema.Struct(
  managerChatMessageRowFields,
).mapFields((fields) => ({
  ...Struct.omit(fields, [
    "reactionKinds",
    "reactionCounts",
    "reactionsReacted",
    "reactionEmoji",
    "reactorKinds",
    "reactorNames",
    "reactorUserIds",
  ]),
  reactions: EffectSchema.optionalKey(EffectSchema.Array(managerChatReactionCountSchema)),
  thread: EffectSchema.optionalKey(managerChatThreadSummarySchema),
  settlesAsk: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackMirrored: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackThreadUrl: EffectSchema.optionalKey(EffectSchema.String),
  slackWritten: EffectSchema.optionalKey(EffectSchema.Boolean),
  slackMessageUrl: EffectSchema.optionalKey(EffectSchema.String),
  slackAuthorPicture: EffectSchema.optionalKey(EffectSchema.String),
  slackUnsent: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(SLACK_UNSENT))),
}));

export const managerChatPageViewSchema = EffectSchema.Struct({
  messages: EffectSchema.Array(managerChatLiveMessageSchema),
  before: EffectSchema.optionalKey(countedNumber),
  asks: EffectSchema.optionalKey(EffectSchema.Array(inboxItemSchema)),
});

export interface ManagerChatThreadView extends ManagerChatPageView {
  readonly root?: ManagerChatLiveMessage;
}

export const managerChatThreadViewSchema = EffectSchema.Struct({
  ...managerChatPageViewSchema.fields,
  root: EffectSchema.optionalKey(managerChatLiveMessageSchema),
});

export function managerChatThreadPageOf(
  rows: typeof MANAGER_CHAT_THREAD_READ.rows.Type,
): ManagerChatThreadView {
  const ordered = orderedLiveRows(MESSAGES, rows.messages);
  const messages = ordered.slice(0, MANAGER_CHAT_THREAD_PAGE).map(managerChatMessageOf);
  const oldest = messages.at(-1);
  const root = rows.root?.[0];

  const asks =
    rows.askItems === undefined
      ? undefined
      : inboxOfLiveRows({
          items: rows.askItems,
          messages: rows.askMessages ?? [],
          files: rows.askFiles ?? [],
        });

  return {
    messages,
    ...(ordered.length > MANAGER_CHAT_THREAD_PAGE && oldest !== undefined
      ? { before: oldest.seq }
      : undefined),
    ...(asks === undefined ? undefined : { asks }),
    ...(root === undefined ? undefined : { root: managerChatMessageOf(root) }),
  };
}

type ThreadLists =
  | "replyCount"
  | "lastReplyAt"
  | "replierKinds"
  | "replierUserIds"
  | "replierNames"
  | "replierFirstAts"
  | "replierPictures"
  | "askedReplyIds";

type PinFields = "pinnedAt" | "pinnedByName" | "pinnedById";

type ReactionLists =
  | "reactionKinds"
  | "reactionCounts"
  | "reactionsReacted"
  | "reactionEmoji"
  | "reactorKinds"
  | "reactorNames"
  | "reactorUserIds";

interface Giver {
  readonly name: string;
  readonly userId: string;
}

function giversOf(
  kinds: readonly string[] | undefined,
  names: readonly string[] | undefined,
  userIds: readonly string[] | undefined,
): ReadonlyMap<string, readonly Giver[]> | undefined {
  if (kinds === undefined || names === undefined) return undefined;
  const givers = new Map<string, Giver[]>();

  kinds.forEach((kind, index) => {
    const name = names[index];

    if (name === undefined || name === "") return;
    givers.set(kind, [...(givers.get(kind) ?? []), { name, userId: userIds?.[index] ?? "" }]);
  });

  return givers;
}

function threadSummaryOf({
  replyCount,
  lastReplyAt,
  replierKinds,
  replierUserIds,
  replierNames,
  replierFirstAts,
  replierPictures,
  askedReplyIds,
}: Partial<Pick<ManagerChatLiveRow, ThreadLists>>): ManagerChatThreadSummary | undefined {
  if (replyCount === undefined || replyCount === null) return undefined;

  const repliers = (replierKinds ?? []).map((kind, at): ManagerChatReplier => {
    const name = replierNames?.[at] ?? "";
    const firstAt = replierFirstAts?.[at] ?? 0;
    const picture = replierPictures?.[at] ?? undefined;

    if (kind === MANAGER_CHAT_AUTHOR.AGENT) return { kind, name, firstAt };
    const person = { kind, userId: replierUserIds?.[at] ?? null, name, firstAt };

    return picture === undefined || picture === "" ? person : { ...person, picture };
  });

  return { count: replyCount, lastAt: lastReplyAt ?? null, repliers, asked: askedReplyIds ?? [] };
}

function slackWrittenOf<Rest extends object>(
  rest: Rest,
  slackWritten: boolean | undefined,
): Rest & { readonly slackWritten?: true } {
  return slackWritten === true ? { ...rest, slackWritten: true as const } : rest;
}

function slackMessageUrlOf<Rest extends object>(
  rest: Rest,
  slackMessageUrl: string | null | undefined,
): Rest & { readonly slackMessageUrl?: string } {
  return slackMessageUrl === undefined || slackMessageUrl === null
    ? rest
    : { ...rest, slackMessageUrl };
}

function slackMarkOf<Rest extends object>(
  rest: Rest,
  slackMirrored: boolean | undefined,
  slackThreadUrl: string | null | undefined,
): Rest & { readonly slackMirrored?: true; readonly slackThreadUrl?: string } {
  if (slackMirrored !== true) return rest;
  const marked = { ...rest, slackMirrored: true as const };

  return slackThreadUrl === undefined || slackThreadUrl === null
    ? marked
    : { ...marked, slackThreadUrl };
}

function slackPictureOf<Rest extends object>(
  rest: Rest,
  slackAuthorPicture: string | null | undefined,
): Rest & { readonly slackAuthorPicture?: string } {
  return slackAuthorPicture === undefined || slackAuthorPicture === null
    ? rest
    : { ...rest, slackAuthorPicture };
}

function slackUnsentOf<Rest extends object>(
  rest: Rest,
  slackUnsent: SlackUnsent | null | undefined,
): Rest & { readonly slackUnsent?: SlackUnsent } {
  return slackUnsent === undefined || slackUnsent === null ? rest : { ...rest, slackUnsent };
}

export function managerChatMessageOf<Row extends ManagerChatMessageRow>(
  row: Row,
): Omit<
  Row,
  | ReactionLists
  | ThreadLists
  | PinFields
  | "slackMirrored"
  | "slackThreadUrl"
  | "slackAuthorPicture"
  | "slackWritten"
  | "slackMessageUrl"
  | "slackUnsent"
> & {
  readonly reactions?: readonly ManagerChatReactionCount[];
  readonly thread?: ManagerChatThreadSummary;
  readonly slackMirrored?: true;
  readonly slackThreadUrl?: string;
  readonly slackWritten?: true;
  readonly slackMessageUrl?: string;
  readonly slackAuthorPicture?: string;
  readonly slackUnsent?: SlackUnsent;
  readonly pinnedAt?: number;
  readonly pinnedByName?: string | null;
  readonly pinnedById?: string | null;
} {
  const {
    reactionKinds,
    reactionCounts,
    reactionsReacted,
    reactionEmoji,
    reactorKinds,
    reactorNames,
    reactorUserIds,
    replyCount,
    lastReplyAt,
    replierKinds,
    replierUserIds,
    replierNames,
    replierFirstAts,
    replierPictures,
    askedReplyIds,
    slackMirrored,
    slackThreadUrl,
    slackWritten,
    slackMessageUrl,
    slackAuthorPicture,
    slackUnsent,
    pinnedAt,
    pinnedByName,
    pinnedById,
    ...unpinned
  } = row;

  const rest =
    pinnedAt === undefined || pinnedAt === null
      ? unpinned
      : {
          ...unpinned,
          pinnedAt,
          pinnedByName: pinnedByName ?? null,
          pinnedById: pinnedById ?? null,
        };

  const thread = threadSummaryOf({
    ...(replyCount === undefined ? undefined : { replyCount }),
    ...(lastReplyAt === undefined ? undefined : { lastReplyAt }),
    ...(replierKinds === undefined ? undefined : { replierKinds }),
    ...(replierUserIds === undefined ? undefined : { replierUserIds }),
    ...(replierNames === undefined ? undefined : { replierNames }),
    ...(replierFirstAts === undefined ? undefined : { replierFirstAts }),
    ...(replierPictures === undefined ? undefined : { replierPictures }),
    ...(askedReplyIds === undefined ? undefined : { askedReplyIds }),
  });

  const marked = slackUnsentOf(
    slackMessageUrlOf(
      slackWrittenOf(
        slackPictureOf(slackMarkOf(rest, slackMirrored, slackThreadUrl), slackAuthorPicture),
        slackWritten,
      ),
      slackMessageUrl,
    ),
    slackUnsent,
  );

  const message = thread === undefined ? marked : { ...marked, thread };

  if (reactionKinds === undefined) return message;
  const givers = giversOf(reactorKinds, reactorNames, reactorUserIds);

  const reactions = reactionKinds.map((kind, index): ManagerChatReactionCount => {
    const given = givers === undefined ? undefined : (givers.get(kind) ?? []);

    return reactionCount(
      kind,
      reactionCounts?.[index] ?? 0,
      reactionsReacted?.[index] === true,
      reactionEmoji?.[index],
      given?.map((giver) => giver.name),
      reactorUserIds === undefined ? undefined : given?.map((giver) => giver.userId),
    );
  });

  return { ...message, reactions };
}

export interface ManagerChatReactionPress {
  readonly messageId: string;
  readonly kind: string;
  readonly reacted: boolean;
  readonly emoji?: string | undefined;
}

export function withReactionPress<Message extends ManagerChatLiveMessage>(
  messages: readonly Message[],
  { messageId, kind, reacted, emoji }: ManagerChatReactionPress,
): readonly Message[] {
  const at = messages.findIndex((message) => message.id === messageId);
  const message = messages[at];

  if (message === undefined) return messages;
  const held = message.reactions ?? [];
  const reactions = withReaction(held, kind, reacted, emoji);

  return reactions === held ? messages : messages.with(at, { ...message, reactions });
}

export interface ManagerChatPinPress {
  readonly messageId: string;
  readonly pinned: boolean;
  readonly pinnedAt: number;
  readonly pinnedByName: string | null;
  readonly pinnedById?: string | null;
}

export function isChatPinned(message: Pick<ManagerChatLiveMessage, "pinnedAt">): boolean {
  return message.pinnedAt !== undefined && message.pinnedAt !== null;
}

export function withPinPress<Message extends ManagerChatLiveMessage>(
  messages: readonly Message[],
  { messageId, pinned, pinnedAt, pinnedByName, pinnedById }: ManagerChatPinPress,
): readonly Message[] {
  const at = messages.findIndex((message) => message.id === messageId);
  const message = messages[at];

  if (message === undefined || isChatPinned(message) === pinned) return messages;

  return messages.with(
    at,
    pinned
      ? { ...message, pinnedAt, pinnedByName, pinnedById: pinnedById ?? null }
      : { ...message, pinnedAt: null, pinnedByName: null, pinnedById: null },
  );
}

export interface ManagerChatEditPress {
  readonly messageId: string;
  readonly text: string;
  readonly answers?: InboxAnswers | undefined;
  readonly editedAt: number;
}

interface EditedRow {
  readonly text: string;
  readonly answers?: InboxAnswers | null | undefined;
  readonly editedAt: number | null;
}

export function chatEditPressed<Row extends EditedRow>(
  row: Row,
  { text, answers }: Pick<ManagerChatEditPress, "text" | "answers">,
  editedAt: number,
): Partial<Pick<Row, "text" | "answers" | "editedAt">> {
  const was = row.answers ?? undefined;
  const repicked = answers !== undefined && was !== undefined && !Equal.equals(was, answers);

  if (row.text === text && !repicked) return {};

  return repicked ? { text, answers, editedAt } : { text, editedAt };
}

export function withEditPress<Message extends ManagerChatLiveMessage>(
  messages: readonly Message[],
  { messageId, editedAt, ...press }: ManagerChatEditPress,
): readonly Message[] {
  const at = messages.findIndex((message) => message.id === messageId);
  const message = messages[at];

  if (message === undefined) return messages;
  const changed = chatEditPressed(message, press, editedAt);

  return Object.keys(changed).length === 0
    ? messages
    : messages.with(at, { ...message, ...changed });
}

export function managerChatPageOf(
  rows: typeof MANAGER_CHAT_READ.rows.Type,
  paging?: ManagerChatPaging,
): ManagerChatPageView {
  const ordered = orderedLiveRows(MESSAGES, rows.messages);
  const length = paging === MANAGER_CHAT_PAGING.TOP ? MANAGER_CHAT_TOP_PAGE : MANAGER_CHAT_PAGE;
  const messages = ordered.slice(0, length).map(managerChatMessageOf);
  const oldest = messages.at(-1);

  const asks =
    rows.askItems === undefined
      ? undefined
      : inboxOfLiveRows({
          items: rows.askItems,
          messages: rows.askMessages ?? [],
          files: rows.askFiles ?? [],
        });

  return {
    messages,
    ...(ordered.length > length && oldest !== undefined ? { before: oldest.seq } : undefined),
    ...(asks === undefined ? undefined : { asks }),
  };
}
