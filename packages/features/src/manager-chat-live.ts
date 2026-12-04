import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema, Struct } from "effect";
import { AGENT_BOUNDS } from "./agent-wire.js";
import { refuses } from "./contract/base.js";
import { inboxOfLiveRows, SCOPE_INBOX_PARTS } from "./inbox-live.js";
import { type InboxItem, inboxItemSchema } from "./inbox-wire.js";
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
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import type { SlackEmoji, SlackEmojiIndex } from "./slack-emoji.js";
import { trimmedText } from "./text-schema.js";

export const MANAGER_CHAT_AUTHOR = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type ManagerChatAuthor = (typeof MANAGER_CHAT_AUTHOR)[keyof typeof MANAGER_CHAT_AUTHOR];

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

export const managerChatReactionCountSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  count: countedNumber,
  reacted: EffectSchema.Boolean,
  emoji: EffectSchema.optionalKey(EffectSchema.String),
  by: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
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

export const managerChatEditRequestSchema = EffectSchema.Struct({
  text: trimmedText(AGENT_BOUNDS.MAX_MESSAGE_CHARS),
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
});

export type ManagerChatEditRequest = typeof managerChatEditRequestSchema.Type;

export const managerChatEditAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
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
): ManagerChatReactionCount {
  const counted: ReactionCountBuilt = { kind, count, reacted };

  if (emoji !== undefined && emoji !== "") counted.emoji = emoji;

  if (by !== undefined) counted.by = by;

  return counted;
}

function withReaction(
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
  const by = held?.by;

  const next = reactionCount(kind, count, reacted, shown, by);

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

/**
 * How a reader asks the chat paged (`MANAGER_CHAT_READ`'s `paging`): by the
 * chat's own messages (`TOP`), each page `MANAGER_CHAT_TOP_PAGE` of them and
 * none of the replies in their threads, each carrying its thread's summary
 * (`ManagerChatThreadSummary`), as a channel opens on its own messages and
 * reads a thread's replies as the thread opens (`MANAGER_CHAT_THREAD_READ`).
 * A reader that names none, as a released one, is answered
 * `MANAGER_CHAT_PAGE` messages a page, replies among them.
 */
export const MANAGER_CHAT_PAGING = {
  QUERY: "paging",
  TOP: "top",
} as const;

export type ManagerChatPaging = typeof MANAGER_CHAT_PAGING.TOP;

/** How many of the chat's own messages a page paged by them holds, enough to fill a tall window. */
export const MANAGER_CHAT_TOP_PAGE = 30;

/** How many messages of a thread a page of its read holds, newest first, its root among them on the oldest page. */
export const MANAGER_CHAT_THREAD_PAGE = 100;

/** How many of a thread's repliers its summary names, in the order they first replied. */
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
  }),
  EffectSchema.Struct({
    name: EffectSchema.String,
    mediaType: EffectSchema.String,
    url: EffectSchema.String,
  }),
]);

export type ManagerChatAttachment = typeof managerChatAttachmentSchema.Type;

interface SendingChatFile {
  readonly name: string;
  readonly mediaType: string;
  readonly data: string;
}

export function sendingChatAttachments(
  files: readonly SendingChatFile[] | undefined,
): readonly ManagerChatAttachment[] {
  return (files ?? []).map((file) => ({
    name: file.name,
    mediaType: file.mediaType,
    url: `data:${file.mediaType};base64,${file.data}`,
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
  text: EffectSchema.String,
  attachments: EffectSchema.Array(managerChatAttachmentSchema),
  threadRoot: EffectSchema.NullOr(EffectSchema.String),
  broadcast: EffectSchema.Boolean,
  turnId: EffectSchema.NullOr(EffectSchema.String),
  lineId: EffectSchema.NullOr(EffectSchema.String),
  inboxMessageId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  createdAt: countedNumber,
  editedAt: EffectSchema.NullOr(countedNumber),
  reactionKinds: EffectSchema.optionalKey(EffectSchema.Array(managerChatReactionKindSchema)),
  reactionCounts: EffectSchema.optionalKey(EffectSchema.Array(countedNumber)),
  reactionsReacted: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.Boolean)),
  reactionEmoji: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  reactorKinds: EffectSchema.optionalKey(EffectSchema.Array(managerChatReactionKindSchema)),
  reactorNames: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
};

/**
 * A message's thread summary as the chat's own messages paged by them carry
 * it, its repliers as lists of one length, as the reactions come; null on
 * every other page, of the chat or of a thread, and left out by a service
 * before it.
 */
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
  askedReplyIds: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  ),
};

/**
 * Whether a Slack thread kept for the Manager is mirrored by the thread a
 * message is the root of, so a reply in it is posted to Slack too, as the
 * chat's read and a thread's carry it; false on a reply, and left out by a
 * service before it. Note that a released reader drops it as it drops every
 * key it does not know, so it needs no `HOSTED_API_VERSION` of its own.
 */
export const slackMirroredField = { slackMirrored: EffectSchema.optionalKey(EffectSchema.Boolean) };

const MESSAGES = liveRows({
  row: EffectSchema.Struct({
    ...managerChatMessageRowFields,
    ...managerChatThreadSummaryFields,
    ...slackMirroredField,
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
    // Note that the Inbox items standing on the page's messages ride on the chat's own read, their threads and files with them, so a message and the ask on it arrive and are drawn together; a service before them answers none.
    askItems: { ...SCOPE_INBOX_PARTS.items, optional: true },
    askMessages: { ...SCOPE_INBOX_PARTS.messages, optional: true },
    askFiles: { ...SCOPE_INBOX_PARTS.files, optional: true },
  },
  // Note that a reader from before the asks keeps the messages alone and sends their digest as `after`, so its poll is held as one keeping every part is.
  olderParts: ["messages"],
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

/**
 * One thread of a Manager's chat, read as it opens: its replies, newest
 * first, `MANAGER_CHAT_THREAD_PAGE` a page before the `seq` the read names,
 * and its root on every page apart from them (`root`), with the asks
 * standing on them, as the chat's own read carries its messages'
 * (`MANAGER_CHAT_READ`).
 * Note that `root` may name any message of the thread, a reply among them,
 * as a link to a reply names it alone, and the thread read is the one it
 * stands in, each reply naming its root.
 */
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
    // Note that the root rides on every page apart from its replies, so a thread opens drawing its root over its newest replies, the replies between read as the reader reaches them.
    root: { ...MESSAGES, optional: true },
    askItems: SCOPE_INBOX_PARTS.items,
    askMessages: SCOPE_INBOX_PARTS.messages,
    askFiles: SCOPE_INBOX_PARTS.files,
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

type ManagerChatLiveRow = LiveRowOf<typeof MESSAGES>;

/** A message's row as any read delivers it, its thread summary where the read carries one. */
type ManagerChatMessageRow = Omit<ManagerChatLiveRow, ThreadLists> &
  Partial<Pick<ManagerChatLiveRow, ThreadLists>>;

/** One who replied in a thread, as its summary names them: the Manager, or a person by their account and the name they last wrote under, and when they first replied. */
type ManagerChatReplier = (
  | { readonly kind: typeof MANAGER_CHAT_AUTHOR.AGENT; readonly name: string }
  | {
      readonly kind: typeof MANAGER_CHAT_AUTHOR.PERSON;
      readonly userId: string | null;
      readonly name: string;
    }
) & { readonly firstAt: number };

/**
 * A message's thread as the chat's page paged by its own messages carries
 * it: how many replied in it in the chat, when last, and who, in the order
 * they first replied, the first `MANAGER_CHAT_THREAD_REPLIERS` of them; and
 * the replies an ask stands on (`asked`), whose asks ride on the page keyed
 * by the reply, so a reader finds their thread. Note that an answer given in
 * the Inbox is no chat row, so a reader adds those its asks carry.
 */
export interface ManagerChatThreadSummary {
  readonly count: number;
  readonly lastAt: number | null;
  readonly repliers: readonly ManagerChatReplier[];
  readonly asked: readonly string[];
}

export type ManagerChatLiveMessage = Omit<ManagerChatLiveRow, ReactionLists | ThreadLists> & {
  readonly reactions?: readonly ManagerChatReactionCount[];
  readonly thread?: ManagerChatThreadSummary;
};

export interface ManagerChatPageView {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly before?: number;
  /** The Inbox items standing on the page's messages, each keyed by the message's id, read with them; none from a service before them. */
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
  ]),
  reactions: EffectSchema.optionalKey(EffectSchema.Array(managerChatReactionCountSchema)),
  thread: EffectSchema.optionalKey(managerChatThreadSummarySchema),
  ...slackMirroredField,
}));

export const managerChatPageViewSchema = EffectSchema.Struct({
  messages: EffectSchema.Array(managerChatLiveMessageSchema),
  before: EffectSchema.optionalKey(countedNumber),
  asks: EffectSchema.optionalKey(EffectSchema.Array(inboxItemSchema)),
});

/** A page of a thread of a Manager's chat: its replies as a chat's page holds messages, and the message it stands on apart from them (`MANAGER_CHAT_THREAD_READ`). */
export interface ManagerChatThreadView extends ManagerChatPageView {
  readonly root?: ManagerChatLiveMessage;
}

export const managerChatThreadViewSchema = EffectSchema.Struct({
  ...managerChatPageViewSchema.fields,
  root: EffectSchema.optionalKey(managerChatLiveMessageSchema),
});

/** The page of a thread a delivery's rows stand for: its replies, one row past them naming where the next older page stands, and its root apart; none where the root is gone. */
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

/** The fields a message's thread summary comes in, which `managerChatMessageOf` folds into `thread`. */
type ThreadLists =
  | "replyCount"
  | "lastReplyAt"
  | "replierKinds"
  | "replierUserIds"
  | "replierNames"
  | "replierFirstAts"
  | "askedReplyIds";

type ReactionLists =
  | "reactionKinds"
  | "reactionCounts"
  | "reactionsReacted"
  | "reactionEmoji"
  | "reactorKinds"
  | "reactorNames";

function giversOf(
  kinds: readonly string[] | undefined,
  names: readonly string[] | undefined,
): ReadonlyMap<string, readonly string[]> | undefined {
  if (kinds === undefined || names === undefined) return undefined;
  const givers = new Map<string, string[]>();

  kinds.forEach((kind, index) => {
    const name = names[index];

    if (name === undefined || name === "") return;
    givers.set(kind, [...(givers.get(kind) ?? []), name]);
  });

  return givers;
}

/** The thread summary a row's lists say, each replier at its place in all three; none where the row carries no count, as only a page paged by the chat's own messages does. */
function threadSummaryOf({
  replyCount,
  lastReplyAt,
  replierKinds,
  replierUserIds,
  replierNames,
  replierFirstAts,
  askedReplyIds,
}: Partial<Pick<ManagerChatLiveRow, ThreadLists>>): ManagerChatThreadSummary | undefined {
  if (replyCount === undefined || replyCount === null) return undefined;

  const repliers = (replierKinds ?? []).map((kind, at): ManagerChatReplier => {
    const name = replierNames?.[at] ?? "";
    const firstAt = replierFirstAts?.[at] ?? 0;

    return kind === MANAGER_CHAT_AUTHOR.AGENT
      ? { kind, name, firstAt }
      : { kind, userId: replierUserIds?.[at] ?? null, name, firstAt };
  });

  return { count: replyCount, lastAt: lastReplyAt ?? null, repliers, asked: askedReplyIds ?? [] };
}

export function managerChatMessageOf<Row extends ManagerChatMessageRow>(
  row: Row,
): Omit<Row, ReactionLists | ThreadLists | "slackMirrored"> & {
  readonly reactions?: readonly ManagerChatReactionCount[];
  readonly thread?: ManagerChatThreadSummary;
  readonly slackMirrored?: true;
} {
  const {
    reactionKinds,
    reactionCounts,
    reactionsReacted,
    reactionEmoji,
    reactorKinds,
    reactorNames,
    replyCount,
    lastReplyAt,
    replierKinds,
    replierUserIds,
    replierNames,
    replierFirstAts,
    askedReplyIds,
    slackMirrored,
    ...rest
  } = row;

  const thread = threadSummaryOf({
    ...(replyCount === undefined ? undefined : { replyCount }),
    ...(lastReplyAt === undefined ? undefined : { lastReplyAt }),
    ...(replierKinds === undefined ? undefined : { replierKinds }),
    ...(replierUserIds === undefined ? undefined : { replierUserIds }),
    ...(replierNames === undefined ? undefined : { replierNames }),
    ...(replierFirstAts === undefined ? undefined : { replierFirstAts }),
    ...(askedReplyIds === undefined ? undefined : { askedReplyIds }),
  });

  // Note that a message carries the Slack mark only where it is one, so a message no Slack thread mirrors reads as it did before the mark.
  const marked = slackMirrored === true ? { ...rest, slackMirrored: true as const } : rest;
  const message = thread === undefined ? marked : { ...marked, thread };

  if (reactionKinds === undefined) return message;
  const givers = giversOf(reactorKinds, reactorNames);

  const reactions = reactionKinds.map((kind, index): ManagerChatReactionCount => {
    return reactionCount(
      kind,
      reactionCounts?.[index] ?? 0,
      reactionsReacted?.[index] === true,
      reactionEmoji?.[index],
      givers === undefined ? undefined : (givers.get(kind) ?? []),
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

export interface ManagerChatEditPress {
  readonly messageId: string;
  readonly text: string;
  readonly editedAt: number;
}

export function withEditPress<Message extends ManagerChatLiveMessage>(
  messages: readonly Message[],
  { messageId, text, editedAt }: ManagerChatEditPress,
): readonly Message[] {
  const at = messages.findIndex((message) => message.id === messageId);
  const message = messages[at];

  if (message === undefined || message.text === text) return messages;

  return messages.with(at, { ...message, text, editedAt });
}

/** The page a delivery's rows stand for, as it was asked paged (`paging`): `MANAGER_CHAT_TOP_PAGE` of the chat's own messages where it was paged by them, else `MANAGER_CHAT_PAGE` messages, one row past it naming where the next older page stands. */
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
