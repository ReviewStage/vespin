import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb, type ScopedDatabase } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { readConversationPictureHashes } from "@repo/database/models/conversation-pictures";
import {
  editManagerSaid,
  MANAGER_SAID_EDIT,
  type ManagerChatFound,
  type ManagerChatMessage,
  type ManagerChatQuery,
  type ManagerChatReplies,
  queryManagerChat,
  queryWorkspaceChats,
  readManagerChatMessage,
  readManagerChatReplies,
  readManagerChatThread,
} from "@repo/database/models/manager-chat-messages";
import {
  MANAGER_CHAT_REACTION_OUTCOME,
  type ManagerChatReactionGiven,
  reactManagerChat,
  readManagerChatReactions,
} from "@repo/database/models/manager-chat-reactions";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  closedPictureDestinations,
  trimmedWithoutPictures,
} from "@repo/features/inbox-attachment-link";
import { LINK_DESTINATION, linkOf, readLink, readMarkdownLink } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { sha256Hex, type WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { DateTime, Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../../core.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { type InboxBodyPicture, readChatAnswers } from "../../inbox/inbox-store.js";
import type { SlackBot } from "../../slack/slack-bot.js";
import {
  editChatReplyInSlack,
  managerWordsNamed,
  mirrorChatReactionToSlack,
} from "../../slack/slack-chat-mirror.js";
import { withAttachmentUploads } from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { type AgentCall, agentToolRejected, callerAgent } from "../agent-tools.js";
import { agentViewer, viewerDb } from "../answer-reach.js";
import { readableAgent } from "../message-quotes.js";
import { reactionNamed } from "../reaction-emoji.js";
import { chatReactionBy, shownReactions } from "../reactions-shown.js";
import { workspaceStepOf } from "../written-mentions.js";
import { messageNamed, readerOf } from "./forwarded-messages.js";
import { bodyFiles, type EmbedTerms, unclosedEmbedRefusal } from "./inbox.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { chatAnswerOf } from "./manager-chat-line.js";
import { posterOf } from "./send-to-user-tool.js";

const EDIT_CHAT_CHARS = 8_000;

const SLACK_EDITED = "Also edited in the Slack thread it was posted to.";

const PICTURES_KEPT =
  "The message already shows the pictures your embeds name, so they stay as sent and their embeds were left out of its words.";

const EDIT_EMBEDS: EmbedTerms = { lead: "Not edited:", pdf: false };

const CHAT_LIMIT = {
  DEFAULT: 20,
  MAX: 100,
} as const;

const SEARCH_POOL = 500;

const CHATS_AT_ONCE = 4;

const SEARCH_POOL_NOTE = `Ranked the newest ${SEARCH_POOL} matches only; sort by timestamp to page through every match.`;

const RESPONSE_FORMAT = {
  DETAILED: "detailed",
  CONCISE: "concise",
} as const;

const SEARCH_SORT = {
  SCORE: "score",
  TIMESTAMP: "timestamp",
} as const;

const YOU = "you";

const ME = "me";

const ALL_CHATS = "all";

const CHAT_REFUSAL = {
  NOT_MANAGER: "Not read: only a Manager has a chat.",
  UNREADABLE: "Not read: the input does not match the tool's schema.",
  UNREAD: "Not read: your chat could not be read; try again.",
  UNREACTED: "Not reacted: your chat could not be written; try again.",
  NO_EMOJI: (name: string) => `Not reacted: no emoji is named ${name}.`,
  BAD_CURSOR: "Not read: cursor is not one a previous read returned as next_cursor.",
  BAD_TIME: (field: string) => `Not read: ${field} is not a time in ISO 8601.`,
  UNKNOWN: (id: string) =>
    `No message in your chat has the id ${id}. Use chat_read_messages or chat_search to find message ids.`,
  UNKNOWN_LINK: (link: string) =>
    `Not read: ${link} is no message in a chat you can open. Use chat_search with filters.in to find message links.`,
  NO_CHAT: (named: string) =>
    `Not read: ${named} is no Manager whose chat you can open. Pass \`${ALL_CHATS}\`, or a Manager's id from ${AGENT_TOOL.LIST_AGENTS}.`,
  UNEDITED: "Not edited: your chat could not be written; try again.",
  NOT_YOURS: "Not edited: that message is not yours; you edit only your own messages.",
  GROWING: "Not edited: that message is still being written; try again once it is done.",
  SPOKEN: `Not edited: that message is a line spoken on a voice call, which stays as it was said; send a new message with ${AGENT_TOOL.SEND_TO_USER} instead.`,
  NEW_EMBEDS: (destinations: readonly string[]) =>
    `Not edited: an edit changes only a message's words, and its pictures stay as sent, so text embeds no picture the message does not already show. ` +
    `Take out the embed of ${destinations.join(", ")} and call again; to show another picture, send it in a new ${AGENT_TOOL.SEND_TO_USER} message.`,
} as const;

const LIMIT = Schema.optionalKey(
  describeWire(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: CHAT_LIMIT.MAX })),
    `How many messages to return, 1 to ${CHAT_LIMIT.MAX}; ${CHAT_LIMIT.DEFAULT} where left out.`,
  ),
);

const CURSOR = Schema.optionalKey(
  describeWire(Schema.String, "The next_cursor a previous read returned, for its next page."),
);

const OLDEST = Schema.optionalKey(
  describeWire(Schema.String, "Only messages sent at or after this time, in ISO 8601."),
);

const LATEST = Schema.optionalKey(
  describeWire(Schema.String, "Only messages sent at or before this time, in ISO 8601."),
);

const FORMAT = Schema.optionalKey(
  describeWire(
    Schema.Literals(Object.values(RESPONSE_FORMAT)),
    "`detailed` (the default) for times and thread info, or `concise` for ids, senders, and words alone.",
  ),
);

const THREAD_FORMAT = Schema.optionalKey(
  describeWire(
    Schema.Literals(Object.values(RESPONSE_FORMAT)),
    "`concise` (the default) for ids, senders, words, media, and reactions, or `detailed` to add times and thread info.",
  ),
);

const READ_CHAT_INPUT = Schema.Struct({
  limit: LIMIT,
  cursor: CURSOR,
  oldest: OLDEST,
  latest: LATEST,
  response_format: FORMAT,
});

const READ_THREAD_INPUT = Schema.Struct({
  message_id: describeWire(
    Schema.Trim.check(Schema.isNonEmpty()),
    "The id of any message of the thread in your own chat, or its message link in another chat you can open.",
  ),
  limit: LIMIT,
  cursor: CURSOR,
  oldest: OLDEST,
  latest: LATEST,
  response_format: THREAD_FORMAT,
});

const SEARCH_CHAT_INPUT = Schema.Struct({
  keywords: Schema.optionalKey(
    describeWire(Schema.String, "Words every result holds, in any case."),
  ),
  filters: Schema.optionalKey(
    Schema.Struct({
      in: Schema.optionalKey(
        describeWire(
          Schema.Trim.check(Schema.isNonEmpty()),
          `Whose chat to search: \`${ALL_CHATS}\` for every Manager's chat you can open, yours included, or one Manager's id or link; your own chat alone where left out.`,
        ),
      ),
      from: Schema.optionalKey(
        describeWire(Schema.String, "Only messages from this person, by name, or `me` for yours."),
      ),
      before: Schema.optionalKey(
        describeWire(Schema.String, "Only messages sent before this time, in ISO 8601."),
      ),
      after: Schema.optionalKey(
        describeWire(Schema.String, "Only messages sent after this time, in ISO 8601."),
      ),
      is_thread: Schema.optionalKey(
        describeWire(Schema.Boolean, "true for thread replies alone, false for none."),
      ),
    }),
  ),
  limit: LIMIT,
  cursor: CURSOR,
  sort: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(SEARCH_SORT)),
      "`score` (the default) for the best matches first, or `timestamp` for the newest first.",
    ),
  ),
  response_format: FORMAT,
});

const REACT_CHAT_INPUT = Schema.Struct({
  message_id: describeWire(Schema.Trim.check(Schema.isNonEmpty()), "The id of the message."),
  name: describeWire(
    Schema.Trim.check(Schema.isNonEmpty()),
    "The emoji's name as Slack writes it, without colons, such as `thumbsup`, `eyes`, `tada`, or " +
      "`white_check_mark`.",
  ),
  remove: Schema.optionalKey(
    describeWire(Schema.Boolean, "true to take your reaction off instead."),
  ),
});

const EDIT_CHAT_INPUT = Schema.Struct({
  message_id: describeWire(
    Schema.Trim.check(Schema.isNonEmpty()),
    `The id of your message, as ${AGENT_TOOL.SEND_TO_USER} answered it.`,
  ),
  text: describeWire(
    Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(EDIT_CHAT_CHARS)),
    "The message's new words in Markdown, replacing its old words whole. Its pictures stay as sent: an embed of one it already shows is left out of its words, and an embed of any other picture is refused.",
  ),
});

export const READ_CHAT_MESSAGES_TOOL = {
  name: AGENT_TOOL.READ_CHAT_MESSAGES,
  description:
    "Read your chat's messages, newest first. Detailed format includes thread info (reply count, " +
    "latest reply). Use chat_read_thread with message_id to read thread replies. Use chat_search " +
    "to search.",
  inputSchema: READ_CHAT_INPUT,
} as const;

export const READ_CHAT_THREAD_TOOL = {
  name: AGENT_TOOL.READ_CHAT_THREAD,
  description:
    "Read a thread of your chat, or of another chat you can open by a message's link: its parent " +
    "message and all replies, oldest first, without times unless response_format is detailed. Use chat_read_messages or chat_search to find " +
    "messages. Use chat_send with thread to reply to a thread of your own chat.",
  inputSchema: READ_THREAD_INPUT,
} as const;

export const SEARCH_CHAT_TOOL = {
  name: AGENT_TOOL.SEARCH_CHAT,
  description:
    "Search your chat's messages, thread replies included, by keywords and filters. Pass " +
    "filters.in to search other Managers' chats you can open: each result then names its Manager " +
    `and its link, which ${AGENT_TOOL.SEND_TO_USER} and ${AGENT_TOOL.MESSAGE_AGENT} take in forward. Use ` +
    "chat_read_thread with a result's message_id, or its link where it has one, to read its thread.",
  inputSchema: SEARCH_CHAT_INPUT,
} as const;

export const REACT_CHAT_TOOL = {
  name: AGENT_TOOL.REACT_CHAT,
  description:
    "Add a reaction to a message in your chat, or take yours off with `remove`. An acknowledgment " +
    "with nothing new to add is a `thumbsup` reaction, never a message.",
  inputSchema: REACT_CHAT_INPUT,
} as const;

export const EDIT_CHAT_TOOL = {
  name: AGENT_TOOL.EDIT_CHAT,
  description:
    `Correct a message you sent with ${AGENT_TOOL.SEND_TO_USER} or ${AGENT_TOOL.SEND_SLACK_MESSAGE} by editing it, never with a second "Correction:" message: a typo, a wrong link or chip, or a wrong fact. ` +
    `An edit mirrors to Slack too and shows (edited), but marks nothing unread and notifies no one, in ${PRODUCT_NAME} or Slack. ` +
    `Never edit an acknowledgment into an outcome: a status outcome or result goes in a new ${AGENT_TOOL.SEND_TO_USER} message, with an ask where they must act. ` +
    `An edit changes only the words, even once its ask is answered or it has replies; the ask itself stays as sent, and changing it is a new ask with \`replaces\`. ` +
    "You edit only your own messages, and never a line spoken on a voice call.",
  inputSchema: EDIT_CHAT_INPUT,
} as const;

interface ChatRead {
  readonly db: ScopedDatabase;
  readonly manager: Agent;
  readonly own: boolean;
}

interface ChatOwner {
  readonly userId: string;
  readonly agentId: string;
  readonly manager: Agent;
}

function ownerOf(call: AgentCall): ChatOwner | undefined {
  const manager = callerAgent(call.caller);

  return manager?.kind === AGENT_KIND.MANAGER
    ? { userId: manager.userId, agentId: manager.id, manager }
    : undefined;
}

function reactionsShown(given: readonly ManagerChatReactionGiven[] | undefined, agent: string) {
  return shownReactions((given ?? []).map((reaction) => chatReactionBy(reaction, agent)));
}

function mediaShown(message: ManagerChatMessage) {
  const media = message.attachments.flatMap((attachment) =>
    "id" in attachment
      ? [
          {
            id: attachment.id,
            type: attachment.mediaType,
            ...(attachment.caption === undefined ? undefined : { caption: attachment.caption }),
          },
        ]
      : [],
  );

  return media.length === 0 ? undefined : { media };
}

function shown(
  chat: ChatRead,
  message: ManagerChatMessage,
  format: string | undefined,
  replies: ManagerChatReplies | undefined,
  reactions: readonly ManagerChatReactionGiven[] | undefined,
  answer: string | undefined,
): WireRecord {
  const byOwn = chat.own && message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const from = byOwn ? YOU : message.authorName;
  const thread = message.threadRoot === null ? undefined : { thread: message.threadRoot };

  const concise = {
    message_id: message.id,
    from,
    ...(answer === undefined ? undefined : { answer }),
    text: message.text,
    ...mediaShown(message),
    ...thread,
    ...(message.editedAt === null ? undefined : { edited: true }),
    ...reactionsShown(reactions, chat.own ? YOU : agentName(chat.manager)),
  };

  if (format === RESPONSE_FORMAT.CONCISE) return concise;

  return {
    ...concise,
    at: message.createdAt.toISOString(),
    ...(message.editedAt === null ? undefined : { edited_at: message.editedAt.toISOString() }),
    ...(message.threadRoot === null ? { reply_count: replies?.count ?? 0 } : undefined),
    ...(replies === undefined ? undefined : { latest_reply: replies.latestAt.toISOString() }),
  };
}

function timeOf(field: string, value: string | undefined): Result.Result<Date | undefined, string> {
  if (value === undefined) return Result.succeed(undefined);
  const at = new Date(value);

  return Number.isNaN(at.getTime())
    ? Result.fail(CHAT_REFUSAL.BAD_TIME(field))
    : Result.succeed(at);
}

function cursorOf(cursor: string | undefined): Result.Result<number, string> {
  if (cursor === undefined) return Result.succeed(0);
  const at = Number(cursor);

  return Number.isInteger(at) && at >= 0
    ? Result.succeed(at)
    : Result.fail(CHAT_REFUSAL.BAD_CURSOR);
}

function pageAsked(
  oldest: string | undefined,
  latest: string | undefined,
  cursor: string | undefined,
): Result.Result<
  {
    readonly from: number;
    readonly window: { readonly sentAfter?: Date; readonly sentBefore?: Date };
  },
  string
> {
  const after = timeOf("oldest", oldest);

  if (Result.isFailure(after)) return Result.fail(after.failure);
  const before = timeOf("latest", latest);

  if (Result.isFailure(before)) return Result.fail(before.failure);

  return Result.map(cursorOf(cursor), (from) => ({
    from,
    window: {
      ...(after.success === undefined ? undefined : { sentAfter: after.success }),
      ...(before.success === undefined ? undefined : { sentBefore: before.success }),
    },
  }));
}

function readChatWith<Input, Requires = DatabaseServices>(
  call: AgentCall,
  input: UnparsedWireValue,
  decode: (input: UnparsedWireValue) => Result.Result<Input, unknown>,
  answer: (owner: ChatOwner, input: Input) => Effect.Effect<WireRecord, StoreFailure, Requires>,
): Effect.Effect<WireRecord, never, Requires> {
  const read = decode(input);

  if (Result.isFailure(read)) return Effect.succeed(agentToolRejected(CHAT_REFUSAL.UNREADABLE));
  const owner = ownerOf(call);

  if (owner === undefined) return Effect.succeed(agentToolRejected(CHAT_REFUSAL.NOT_MANAGER));

  return answer(owner, read.success).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => agentToolRejected(CHAT_REFUSAL.UNREAD)),
  );
}

const ownChat = (owner: ChatOwner) =>
  Effect.map(memberDb(owner.userId), (db): ChatRead => ({ db, manager: owner.manager, own: true }));

const openedChat = Effect.fnUntraced(function* (owner: ChatOwner, agentId: string) {
  if (agentId === owner.agentId) return Option.some(yield* ownChat(owner));
  const found = yield* readableAgent(readerOf(owner.manager), agentId);
  const db = yield* viewerDb(agentViewer(owner.manager));

  return Option.map(
    Option.filter(found, (agent) => agent.kind === AGENT_KIND.MANAGER),
    (manager): ChatRead => ({ db, manager, own: false }),
  );
});

const shownIn = (
  owner: ChatOwner,
  chat: ChatRead,
  messages: readonly ManagerChatMessage[],
  format: string | undefined,
) =>
  Effect.map(
    Effect.all(
      {
        replies: readManagerChatReplies(
          chat.db,
          chat.manager.id,
          messages.flatMap((message) => (message.threadRoot === null ? [message.id] : [])),
        ),
        reactions: readManagerChatReactions(
          owner.userId,
          chat.manager.id,
          messages.map((message) => message.id),
        ),
        answers: readChatAnswers(
          chat.db,
          chat.manager.id,
          messages.flatMap((message) =>
            message.inboxMessageId === null ? [] : [message.inboxMessageId],
          ),
        ),
      },
      { concurrency: "unbounded" },
    ),
    ({ replies, reactions, answers }) =>
      messages.map((message) =>
        shown(
          chat,
          message,
          format,
          replies.get(message.id),
          reactions.get(message.id),
          chatAnswerOf(message, answers),
        ),
      ),
  );

function answerOf(messages: readonly WireRecord[], next: string | undefined): WireRecord {
  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    messages,
    ...(next === undefined ? undefined : { next_cursor: next }),
  };
}

const answered = (
  owner: ChatOwner,
  chat: ChatRead,
  messages: readonly ManagerChatMessage[],
  format: string | undefined,
  next: string | undefined,
) => Effect.map(shownIn(owner, chat, messages, format), (rows) => answerOf(rows, next));

const answeredAcross = Effect.fnUntraced(function* (
  owner: ChatOwner,
  found: readonly ManagerChatFound[],
  format: string | undefined,
  next: string | undefined,
) {
  const step = yield* workspaceStepOf(owner.userId, owner.manager.organizationId);

  const rows = yield* Effect.forEach(
    new Set(found.map((message) => message.agentId)),
    Effect.fnUntraced(function* (agentId) {
      const chat = yield* openedChat(owner, agentId);

      if (Option.isNone(chat)) return [];
      const messages = found.filter((message) => message.agentId === agentId);
      const manager = { id: agentId, name: agentName(chat.value.manager) };

      return (yield* shownIn(owner, chat.value, messages, format)).map((row, index) => {
        const messageId = messages[index]?.id ?? "";

        return [
          `${agentId}/${messageId}`,
          {
            ...row,
            manager,
            link: linkOf({ kind: LINK_DESTINATION.MESSAGE, agentId, messageId }, step),
          },
        ] as const;
      });
    }),
    { concurrency: CHATS_AT_ONCE },
  );

  const byKey = new Map<string, WireRecord>(rows.flat());

  return answerOf(
    found.flatMap(({ agentId, id }) => {
      const row = byKey.get(`${agentId}/${id}`);

      return row === undefined ? [] : [row];
    }),
    next,
  );
});

export function runReadChatMessages(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return readChatWith(call, input, Schema.decodeUnknownResult(READ_CHAT_INPUT), (owner, read) => {
    const asked = pageAsked(read.oldest, read.latest, read.cursor);

    if (Result.isFailure(asked)) return Effect.succeed(agentToolRejected(asked.failure));
    const { from, window } = asked.success;
    const limit = read.limit ?? CHAT_LIMIT.DEFAULT;

    return Effect.flatMap(
      Effect.flatMap(memberDb(owner.userId), (db) =>
        queryManagerChat(db, owner.agentId, {
          top: true,
          ...window,
          ...(from === 0 ? undefined : { beforeSeq: from }),
          limit,
        }),
      ),
      (messages) => {
        const last = messages.at(-1);
        const next = messages.length === limit && last !== undefined ? String(last.seq) : undefined;

        return Effect.flatMap(ownChat(owner), (chat) =>
          answered(owner, chat, messages, read.response_format, next),
        );
      },
    );
  });
}

export function runReadChatThread(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return readChatWith(call, input, Schema.decodeUnknownResult(READ_THREAD_INPUT), (owner, read) => {
    const asked = pageAsked(read.oldest, read.latest, read.cursor);

    if (Result.isFailure(asked)) return Effect.succeed(agentToolRejected(asked.failure));
    const { from, window } = asked.success;

    return Effect.gen(function* () {
      const { agentId, messageId } = messageNamed(owner.manager, read.message_id);

      const unknown = agentToolRejected(
        messageId === read.message_id
          ? CHAT_REFUSAL.UNKNOWN(read.message_id)
          : CHAT_REFUSAL.UNKNOWN_LINK(read.message_id),
      );

      const opened = yield* openedChat(owner, agentId);

      if (Option.isNone(opened)) return unknown;
      const chat = opened.value;
      const named = yield* readManagerChatMessage(chat.db, agentId, messageId);

      if (Option.isNone(named)) return unknown;
      const root = named.value.threadRoot ?? named.value.id;
      const [parent, ...replies] = yield* readManagerChatThread(chat.db, agentId, root);

      const { sentAfter, sentBefore } = window;

      const inWindow = replies.filter(
        (reply) =>
          (sentAfter === undefined || reply.createdAt >= sentAfter) &&
          (sentBefore === undefined || reply.createdAt <= sentBefore),
      );

      const limit = read.limit ?? CHAT_LIMIT.DEFAULT;
      const page = inWindow.slice(from, from + limit);
      const more = from + limit < inWindow.length;

      return yield* answered(
        owner,
        chat,
        [...(parent === undefined || from > 0 ? [] : [parent]), ...page],
        read.response_format ?? RESPONSE_FORMAT.CONCISE,
        more ? String(from + limit) : undefined,
      );
    });
  });
}

function scoreOf(message: ManagerChatMessage, keywords: readonly string[]): number {
  const words = message.text.toLowerCase();

  return keywords.reduce((sum, keyword) => sum + words.split(keyword).length - 1, 0);
}

function managerNamed(named: string): string {
  const place = readLink(readMarkdownLink(named)?.target ?? named)?.place;

  return place?.kind === LINK_DESTINATION.AGENT ? place.agentId : named;
}

type ChatFinder = (
  query: ManagerChatQuery,
) => Effect.Effect<readonly ManagerChatFound[], StoreFailure, DatabaseServices>;

interface SearchedChats {
  readonly find: ChatFinder;
  readonly answer: (
    found: readonly ManagerChatFound[],
    format: string | undefined,
    next: string | undefined,
  ) => Effect.Effect<WireRecord, StoreFailure, DatabaseServices>;
}

const searchedChats = Effect.fnUntraced(function* (
  owner: ChatOwner,
  place: string | undefined,
  byMe: boolean,
): Effect.fn.Return<Option.Option<SearchedChats>, StoreFailure, DatabaseServices> {
  if (place === undefined) {
    const chat = yield* ownChat(owner);

    return Option.some({
      find: (query) =>
        Effect.flatMap(memberDb(owner.userId), (db) => queryManagerChat(db, owner.agentId, query)),
      answer: (found, format, next) => answered(owner, chat, found, format, next),
    });
  }

  const across: Pick<SearchedChats, "answer"> = {
    answer: (found, format, next) => answeredAcross(owner, found, format, next),
  };

  const agentId = place === ALL_CHATS ? undefined : managerNamed(place);

  if (agentId !== undefined && Option.isNone(yield* openedChat(owner, agentId))) {
    return Option.none();
  }

  if (byMe && agentId !== undefined && agentId !== owner.agentId) {
    return Option.some({ ...across, find: () => Effect.succeed([]) });
  }

  const searched = byMe ? owner.agentId : agentId;
  const db = yield* viewerDb(agentViewer(owner.manager));

  const chats = {
    workspaceId: owner.manager.organizationId,
    ...(searched === undefined ? undefined : { agentId: searched }),
  };

  return Option.some({ ...across, find: (query) => queryWorkspaceChats(db, chats, query) });
});

export function runSearchChat(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return readChatWith(call, input, Schema.decodeUnknownResult(SEARCH_CHAT_INPUT), (owner, read) =>
    Effect.gen(function* () {
      const filters = read.filters ?? {};
      const asked = pageAsked(filters.after, filters.before, read.cursor);

      if (Result.isFailure(asked)) return agentToolRejected(asked.failure);
      const { from, window } = asked.success;

      const keywords = (read.keywords ?? "")
        .toLowerCase()
        .split(/\s+/u)
        .filter((word) => word !== "");

      const named = filters.from?.trim().toLowerCase();
      const byMe = named === ME || named === YOU;

      const sender =
        named === undefined || named === ""
          ? undefined
          : byMe
            ? ({ manager: true } as const)
            : filters.in === undefined
              ? ({ manager: false, name: named } as const)
              : ({ name: named } as const);

      const chats = yield* searchedChats(owner, filters.in, byMe);

      if (Option.isNone(chats)) return agentToolRejected(CHAT_REFUSAL.NO_CHAT(filters.in ?? ""));
      const { find, answer } = chats.value;
      const limit = read.limit ?? CHAT_LIMIT.DEFAULT;

      const filtered = {
        words: keywords,
        ...(sender === undefined ? undefined : { from: sender }),
        ...(filters.is_thread === undefined ? undefined : { top: !filters.is_thread }),
        ...window,
      };

      if (read.sort === SEARCH_SORT.TIMESTAMP || keywords.length === 0) {
        const found = yield* find({ ...filtered, offset: from, limit: limit + 1 });

        return yield* answer(
          found.slice(0, limit),
          read.response_format,
          found.length > limit ? String(from + limit) : undefined,
        );
      }

      const found = yield* find({ ...filtered, limit: SEARCH_POOL + 1 });
      const pool = found.slice(0, SEARCH_POOL);
      const ranked = pool.toSorted((a, b) => scoreOf(b, keywords) - scoreOf(a, keywords));

      const page = yield* answer(
        ranked.slice(from, from + limit),
        read.response_format,
        from + limit < ranked.length ? String(from + limit) : undefined,
      );

      return found.length > SEARCH_POOL ? { ...page, note: SEARCH_POOL_NOTE } : page;
    }),
  );
}

export function runReactChat(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return readChatWith(call, input, Schema.decodeUnknownResult(REACT_CHAT_INPUT), (owner, react) =>
    Effect.gen(function* () {
      const reaction = reactionNamed(react.name);

      if (reaction === undefined) return agentToolRejected(CHAT_REFUSAL.NO_EMOJI(react.name));

      const outcome = yield* reactManagerChat(owner.userId, {
        agentId: owner.agentId,
        messageId: react.message_id,
        by: MANAGER_CHAT_AUTHOR.AGENT,
        kind: reaction.name,
        emoji: reaction.emoji,
        reacted: react.remove !== true,
        now: yield* DateTime.nowAsDate,
      });

      if (outcome.status === MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE) {
        return agentToolRejected(CHAT_REFUSAL.UNKNOWN(react.message_id));
      }

      if (outcome.changed) {
        yield* mirrorChatReactionToSlack(
          owner.manager,
          react.message_id,
          reaction.name,
          react.remove !== true,
        );
      }

      return { status: ACTION_RESULT_STATUS.ACCEPTED };
    }).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => agentToolRejected(CHAT_REFUSAL.UNREACTED)),
    ),
  );
}

function addedEmbeds(was: string, text: string): readonly string[] {
  const held = new Set(closedPictureDestinations(was));

  return closedPictureDestinations(text).filter((destination) => !held.has(destination));
}

function hashOf(file: InboxBodyPicture): string {
  return "landed" in file ? file.landed.sha256 : sha256Hex(file.bytes);
}

interface EditWords {
  readonly text: string;
  readonly kept: boolean;
}

function editWords(
  manager: Agent,
  message: ManagerChatMessage,
  text: string,
  sandbox: InboxSandboxDoor,
): Effect.Effect<
  Result.Result<EditWords, string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const unclosed = unclosedEmbedRefusal(EDIT_EMBEDS.lead, text);

  if (unclosed !== undefined) return Effect.succeed(Result.fail(unclosed));

  const added = addedEmbeds(message.text, text);

  if (added.length === 0) return Effect.succeed(Result.succeed({ text, kept: false }));

  return Effect.gen(function* () {
    const embeds = added.map((destination) => `![](<${destination}>)`).join("\n");
    const named = yield* bodyFiles(posterOf(manager), embeds, sandbox, EDIT_EMBEDS);

    if (Result.isFailure(named)) return Result.fail(named.failure);

    const shown = yield* readConversationPictureHashes(
      manager.conversationId,
      message.attachments.flatMap((attachment) => ("id" in attachment ? [attachment.id] : [])),
    );

    const kept = new Set(
      named.success.files.flatMap((file) => (shown.has(hashOf(file)) ? [file.path] : [])),
    );

    const unshown = added.filter((destination) => !kept.has(destination));

    if (unshown.length > 0) return Result.fail(CHAT_REFUSAL.NEW_EMBEDS(unshown));

    return Result.succeed({
      text: trimmedWithoutPictures(text, (destination) => kept.has(destination)).text,
      kept: true,
    });
  }).pipe(withAttachmentUploads);
}

export function runEditChat(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, DatabaseServices | SlackBot> {
  return readChatWith(call, input, Schema.decodeUnknownResult(EDIT_CHAT_INPUT), (owner, edit) =>
    Effect.gen(function* () {
      const standing = yield* readManagerChatMessage(
        yield* memberDb(owner.userId),
        owner.agentId,
        edit.message_id,
      );

      const words = Option.isSome(standing)
        ? yield* editWords(owner.manager, standing.value, edit.text, sandbox)
        : Result.succeed({ text: edit.text, kept: false });

      if (Result.isFailure(words)) return agentToolRejected(words.failure);

      const outcome = yield* editManagerSaid({
        userId: owner.userId,
        managerId: owner.agentId,
        messageId: edit.message_id,
        text: yield* managerWordsNamed(owner.manager, words.success.text),
        now: yield* DateTime.nowAsDate,
      });

      switch (outcome.status) {
        case MANAGER_SAID_EDIT.EDITED: {
          const answer: WireRecord = {
            status: ACTION_RESULT_STATUS.ACCEPTED,
            message_id: outcome.message.id,
            ...(words.success.kept ? { note: PICTURES_KEPT } : undefined),
          };

          const inSlack = yield* editChatReplyInSlack(
            owner.manager,
            outcome.message.id,
            outcome.message.text,
          );

          return inSlack ? { ...answer, slack: SLACK_EDITED } : answer;
        }

        case MANAGER_SAID_EDIT.NOT_OWN:
          return agentToolRejected(CHAT_REFUSAL.NOT_YOURS);
        case MANAGER_SAID_EDIT.SPOKEN:
          return agentToolRejected(CHAT_REFUSAL.SPOKEN);
        case MANAGER_SAID_EDIT.GROWING:
          return agentToolRejected(CHAT_REFUSAL.GROWING);
        case MANAGER_SAID_EDIT.NO_MESSAGE:
          return agentToolRejected(CHAT_REFUSAL.UNKNOWN(edit.message_id));
      }
    }).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => agentToolRejected(CHAT_REFUSAL.UNEDITED)),
    ),
  );
}
