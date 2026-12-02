/**
 * manager-chat-live.ts -- a Manager's chat, one page of it, followed over the service's held poll: who may write a message, the rows its statement delivers, and the page as a reader draws it.
 *
 * A read follows one page of one Manager's chat (`manager_chat_message`),
 * newest first: the newest messages where its query names no `before`, or
 * the newest older than the `seq` it names, so a reader holding the newest
 * page asks the next older one by the oldest `seq` it holds. A page is
 * every message in its span, replies among them, each carrying its
 * thread's root, so the reader groups them. Its statement reads one row
 * more than a page holds, which says an older page stands, and the reader
 * draws a page without it (`managerChatPageOf`). Each row carries its
 * `seq`, since Realtime keeps no order. The service answers `not-found`
 * for an agent the account does not reach, or one that is no Manager.
 *
 * Each message carries its reactions, one per kind given, with how many
 * gave it and whether the reader did, the Manager among the givers. A kind
 * is Slack's name for its emoji (`thumbsup`, `tada`), any name at all, so
 * a build reads every kind a later service gives, and the row carries each
 * kind's emoji beside it, so a build draws a kind it has never heard of.
 * Each kind names who gave it, the reader left out, since its mark says
 * the reader: a member by their name and the Manager by its own, the first
 * `MANAGER_CHAT_REACTION_NAMES` of them in the order they gave it.
 * Note that its row carries them as lists of one length, a kind, its
 * count, the reader's mark, and its emoji at each place, which the reader
 * zips (`managerChatPageOf`), because the statement builds no JSON:
 * Postgres marks its builders only stable, and a live statement calls
 * immutable functions alone. The lists are optional, so a build from
 * before reactions reads the row as it did, and one after reads none on a
 * row from a service before them, or no emoji from a service before any
 * kind but 👍 and 👎.
 */

import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema, Struct } from "effect";
import { AGENT_BOUNDS } from "./agent-wire.js";
import { refuses } from "./contract/base.js";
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

/** Who wrote a message of a Manager's chat: a person, or the Manager itself. */
export const MANAGER_CHAT_AUTHOR = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type ManagerChatAuthor = (typeof MANAGER_CHAT_AUTHOR)[keyof typeof MANAGER_CHAT_AUTHOR];

/** The reactions offered first, by Slack's name for each emoji: 👍 and 👎, which a message's reactions stand first in, in this order. */
export const MANAGER_CHAT_REACTION = {
  THUMBS_UP: "thumbsup",
  THUMBS_DOWN: "thumbsdown",
} as const;

export type ManagerChatReaction =
  (typeof MANAGER_CHAT_REACTION)[keyof typeof MANAGER_CHAT_REACTION];

/** The longest name of a reaction's kind the wire carries. */
const MAX_REACTION_KIND_LENGTH = 100;

/** A reaction's kind as the wire carries it: Slack's name for its emoji, of any emoji, so a build reads a kind a later service takes. */
export const managerChatReactionKindSchema = EffectSchema.NonEmptyString.check(
  EffectSchema.isMaxLength(MAX_REACTION_KIND_LENGTH),
);

/** Whether a reaction's kind is one of the reactions offered first, 👍 or 👎. */
export const isOfferedReaction = EffectSchema.is(
  EffectSchema.Literals(Object.values(MANAGER_CHAT_REACTION)),
);

/** The most givers of one kind a message's row names, the rest counted. */
export const MANAGER_CHAT_REACTION_NAMES = 10;

/** One kind of reaction a message was given: how many gave it, the Manager among them, whether the reader did, its emoji, where the service sent it, and who gave it beside the reader, by name, where the service named them. */
export const managerChatReactionCountSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  count: countedNumber,
  reacted: EffectSchema.Boolean,
  emoji: EffectSchema.optionalKey(EffectSchema.String),
  by: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
});

export type ManagerChatReactionCount = typeof managerChatReactionCountSchema.Type;

/** A member's reaction given a message of a Manager's chat, or taken off it (`POST /api/agents/{id}/chat-messages/{message}/reactions`): its kind, and whether it stands after, so one sent again lands as the first did. */
export const managerChatReactRequestSchema = EffectSchema.Struct({
  kind: managerChatReactionKindSchema,
  reacted: EffectSchema.Boolean,
});

export type ManagerChatReactRequest = typeof managerChatReactRequestSchema.Type;

/** A member's reaction taken: whether it changed what stood, which one given twice, or taken off one never given, does not. */
export const managerChatReactAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
});

/**
 * A member's edit of their own message of a Manager's chat
 * (`PATCH /api/agents/{id}/chat-messages/{message}`): its words as they now
 * stand, never empty, and the key the line telling the Manager of it goes
 * under, so an edit sent again tells it once. Its files stand as they were.
 */
export const managerChatEditRequestSchema = EffectSchema.Struct({
  text: trimmedText(AGENT_BOUNDS.MAX_MESSAGE_CHARS),
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
});

export type ManagerChatEditRequest = typeof managerChatEditRequestSchema.Type;

/** A member's edit taken: whether it changed the words, which words as they already stand do not, and the Manager told of it where it did. */
export const managerChatEditAnswerSchema = EffectSchema.Struct({
  changed: EffectSchema.Boolean,
});

/** The reactions offered first, in the order they stand first in a message's reactions. */
const REACTION_ORDER: readonly string[] = Object.values(MANAGER_CHAT_REACTION);

/** Where a kind stands among a message's reactions: an offered one at its place in `REACTION_ORDER`, every other after them. */
function reactionRank(kind: string): number {
  const at = REACTION_ORDER.indexOf(kind);

  return at === -1 ? REACTION_ORDER.length : at;
}

/** One kind of reaction as it is built, its emoji and givers added where they stand. */
type ReactionCountBuilt = {
  -readonly [Key in keyof ManagerChatReactionCount]: ManagerChatReactionCount[Key];
};

/** One kind of reaction, its emoji where it has one and its givers where they were named. */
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

/**
 * A message's reactions with the reader's own of `kind` given or taken off,
 * as `reacted` says: counted one more where the reader gives one they had
 * not, one fewer where they take theirs off, gone where nobody else gave
 * it, and left as they stand where the reader's stands so already, so the
 * same press drawn twice counts once. A message's reactions stand as the
 * statement reads them: 👍 and 👎 first, in `MANAGER_CHAT_REACTION`'s
 * order, then every other kind in the order it was first given, so a kind
 * new to the message stands last of those, and one already given keeps its
 * place. `emoji` is the kind's, kept where the kind stands with one.
 */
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
  // Note that the reader is never among a kind's givers by name, so the names stand as they were.
  const by = held?.by;

  const next = reactionCount(kind, count, reacted, shown, by);

  if (held !== undefined) return reactions.map((reaction) => (reaction === held ? next : reaction));

  // Note that the sort is stable, so the kinds past the offered ones keep the order they were first given in.
  return [...reactions, next].sort((a, b) => reactionRank(a.kind) - reactionRank(b.kind));
}

/**
 * The reaction an emoji Slack names is given and kept as: its kind, Slack's
 * first name for it, or the name an offered reaction shipped with where it
 * is one (👍 is `thumbsup`, never `+1`), so one emoji given by any of its
 * names is one reaction; none where Slack names no such emoji.
 */
function reactionOf(index: SlackEmojiIndex, found: SlackEmoji | undefined): SlackEmoji | undefined {
  if (found === undefined) return undefined;
  const offered = REACTION_ORDER.find((kind) => index.byName(kind)?.emoji === found.emoji);

  return { emoji: found.emoji, name: offered ?? found.name };
}

/** The reaction a name Slack gives an emoji is kept as (`reactionOf`): `+1` as `thumbsup`, `tada` as itself. */
export function reactionOfName(index: SlackEmojiIndex, name: string): SlackEmoji | undefined {
  return reactionOf(index, index.byName(name));
}

/** The reaction an emoji is kept as (`reactionOf`), however its variation selector is spelled. */
export function reactionOfEmoji(index: SlackEmojiIndex, emoji: string): SlackEmoji | undefined {
  return reactionOf(index, index.byEmoji(emoji));
}

/** How many messages one page of a Manager's chat holds. */
export const MANAGER_CHAT_PAGE = 50;

/**
 * A file a message carries, by the reference its line keeps it under, and
 * named as it was sent: a picture by the id it was kept under, a person's
 * under its file's name or one of a set the Manager showed under its
 * caption, with its size where it was kept with one, as a set the Manager
 * showed is, so a reader draws it at its shape before its bytes land; and
 * any other file a person sent (a text file, a PDF, a picture not kept) by
 * its bytes as a `data:` URL, as their line carries it.
 */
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

/** A file a person's line carries on its way to the chat, by its bytes in base64, as the send hands it. */
interface SendingChatFile {
  readonly name: string;
  readonly mediaType: string;
  readonly data: string;
}

/** The files of a person's line on its way to the chat as its row will carry them once it lands, each by its bytes, so a reader draws its pictures before the row is read back. */
export function sendingChatAttachments(
  files: readonly SendingChatFile[] | undefined,
): readonly ManagerChatAttachment[] {
  return (files ?? []).map((file) => ({
    name: file.name,
    mediaType: file.mediaType,
    url: `data:${file.mediaType};base64,${file.data}`,
  }));
}

/**
 * One message as its row delivers it: the key it was written under, its
 * author, its words and files, the root of the thread it replies in, the
 * turn and line it stands with, its instants in epoch milliseconds, and its
 * reactions as lists of one length, in the order `withReaction` draws them,
 * and who gave each by name as two more lists of one length of their own,
 * each giver's kind and name, absent from a service before them. The key is the one a person's send went
 * under, which their message on its way is held by, so a reader lets that
 * message go in the draw its row lands in, whether or not the send has
 * answered.
 */
export const managerChatMessageRowFields = {
  id: EffectSchema.String,
  seq: countedNumber,
  clientKey: EffectSchema.String,
  /** Who wrote it; an author this build does not know reads as a person, drawn under the name the row carries and never as the Manager's own words. */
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
  /**
   * The Inbox message whose words it carries: a person's reply on the thread
   * of an ask that stands on a message of the chat, written to the chat too,
   * so a reader drawing that Inbox thread beside the chat skips its copy.
   * Null on every other message, and absent from a service before it.
   */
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

const MESSAGES = liveRows({
  row: EffectSchema.Struct(managerChatMessageRowFields),
  key: "id",
  order: [["seq", ORDER.DESC]],
});

/**
 * One page of a Manager's chat, by the agent its query names under `?id=`
 * and the `seq` the page stands before under `&before=`, the newest where it
 * names none: its messages, one statement. A `before` that spells no whole
 * number reads no messages.
 */
export const MANAGER_CHAT_READ = liveRead({
  name: "managerChat",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_CHAT,
  params: {
    id: LIVE_PARAM.ID,
    before: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { messages: MESSAGES },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

/** A message's row as the statement delivers it, its reactions in lists of one length. */
type ManagerChatLiveRow = LiveRowOf<typeof MESSAGES>;

/** One message of a Manager's chat, as a reader draws it: its row, its reactions zipped into one list; none from a service before reactions. */
export type ManagerChatLiveMessage = Omit<ManagerChatLiveRow, ReactionLists> & {
  readonly reactions?: readonly ManagerChatReactionCount[];
};

/** One page of a Manager's chat as a reader draws it: its messages, newest first, and the `seq` to ask the next older page before, absent where the page reaches the chat's start. */
export interface ManagerChatPageView {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly before?: number;
}

/** One message of a Manager's chat as a reader draws it (`ManagerChatLiveMessage`), as the devices keep it across a launch (`held-kept.ts`): its row, its reactions zipped into one list. */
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
}));

/**
 * A page of a Manager's chat as a reader draws it (`ManagerChatPageView`),
 * as the phone keeps its newest page across a launch (`held-kept.ts`): each
 * message with its reactions zipped into one list, and where the next
 * older page stands before.
 */
export const managerChatPageViewSchema = EffectSchema.Struct({
  messages: EffectSchema.Array(managerChatLiveMessageSchema),
  before: EffectSchema.optionalKey(countedNumber),
});

/** The lists a message's row carries its reactions in, which a reader zips into one (`managerChatMessageOf`). */
type ReactionLists =
  | "reactionKinds"
  | "reactionCounts"
  | "reactionsReacted"
  | "reactionEmoji"
  | "reactorKinds"
  | "reactorNames";

/** Who gave each kind by name, from a row's givers' lists, in the order the row names them; none from a service before them. */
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

/** A message from its row, any read's row that carries a message's fields: its reactions zipped from the row's lists, a kind with no count or mark beside it read as none given and not the reader's, one with no emoji beside it drawn by its name alone, and each named by who gave it where the row names them. */
export function managerChatMessageOf<Row extends ManagerChatLiveRow>(
  row: Row,
): Omit<Row, ReactionLists> & { readonly reactions?: readonly ManagerChatReactionCount[] } {
  const {
    reactionKinds,
    reactionCounts,
    reactionsReacted,
    reactionEmoji,
    reactorKinds,
    reactorNames,
    ...message
  } = row;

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

/** The reader's reaction given a message of the chat, or taken off it, as a reader draws it before the chat's read carries it: the message, the kind, whether it stands after, and the kind's emoji, where the press knows it. */
export interface ManagerChatReactionPress {
  readonly messageId: string;
  readonly kind: string;
  readonly reacted: boolean;
  readonly emoji?: string | undefined;
}

/** `messages` with `press` drawn on the message it names (`withReaction`): the very list where none is that message or its reaction stands so already. */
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

/** The reader's edit of their own message of the chat, as a reader draws it before the chat's read carries it: the message, its words as they now stand, and when. */
export interface ManagerChatEditPress {
  readonly messageId: string;
  readonly text: string;
  readonly editedAt: number;
}

/** `messages` with `press` drawn on the message it names, its words those given and marked edited: the very list where none is that message or its words stand so already. */
export function withEditPress<Message extends ManagerChatLiveMessage>(
  messages: readonly Message[],
  { messageId, text, editedAt }: ManagerChatEditPress,
): readonly Message[] {
  const at = messages.findIndex((message) => message.id === messageId);
  const message = messages[at];

  if (message === undefined || message.text === text) return messages;

  return messages.with(at, { ...message, text, editedAt });
}

/** A page of the chat from its rows: at most a page of them, newest first, and where the next older page stands before, where the statement read past the page. */
export function managerChatPageOf(rows: typeof MANAGER_CHAT_READ.rows.Type): ManagerChatPageView {
  const ordered = orderedLiveRows(MESSAGES, rows.messages);
  const messages = ordered.slice(0, MANAGER_CHAT_PAGE).map(managerChatMessageOf);
  const oldest = messages.at(-1);

  return ordered.length > MANAGER_CHAT_PAGE && oldest !== undefined
    ? { messages, before: oldest.seq }
    : { messages };
}
