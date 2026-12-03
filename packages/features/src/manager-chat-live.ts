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

const MESSAGES = liveRows({
  row: EffectSchema.Struct(managerChatMessageRowFields),
  key: "id",
  order: [["seq", ORDER.DESC]],
});

export const MANAGER_CHAT_READ = liveRead({
  name: "managerChat",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_CHAT,
  params: {
    id: LIVE_PARAM.ID,
    before: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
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

type ManagerChatLiveRow = LiveRowOf<typeof MESSAGES>;

export type ManagerChatLiveMessage = Omit<ManagerChatLiveRow, ReactionLists> & {
  readonly reactions?: readonly ManagerChatReactionCount[];
};

export interface ManagerChatPageView {
  readonly messages: readonly ManagerChatLiveMessage[];
  readonly before?: number;
  /** The Inbox items standing on the page's messages, each keyed by the message's id, read with them; none from a service before them. */
  readonly asks?: readonly InboxItem[];
}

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

export const managerChatPageViewSchema = EffectSchema.Struct({
  messages: EffectSchema.Array(managerChatLiveMessageSchema),
  before: EffectSchema.optionalKey(countedNumber),
  asks: EffectSchema.optionalKey(EffectSchema.Array(inboxItemSchema)),
});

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

export function managerChatPageOf(rows: typeof MANAGER_CHAT_READ.rows.Type): ManagerChatPageView {
  const ordered = orderedLiveRows(MESSAGES, rows.messages);
  const messages = ordered.slice(0, MANAGER_CHAT_PAGE).map(managerChatMessageOf);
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
    ...(ordered.length > MANAGER_CHAT_PAGE && oldest !== undefined
      ? { before: oldest.seq }
      : undefined),
    ...(asks === undefined ? undefined : { asks }),
  };
}
