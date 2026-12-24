import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { readConversationPictureHashes } from "@repo/database/models/conversation-pictures";
import {
  editManagerSaid,
  MANAGER_SAID_EDIT,
  type ManagerChatMessage,
  type ManagerChatReplies,
  queryManagerChat,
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
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { sha256Hex, type WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { DateTime, Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../../core.js";
import { logStoreFailure } from "../../http/store-failure.js";
import {
  type ChatAnswer,
  type InboxBodyPicture,
  readChatAnswers,
} from "../../inbox/inbox-store.js";
import type { SlackBot } from "../../slack/slack-bot.js";
import {
  editChatReplyInSlack,
  managerWordsNamed,
  mirrorChatReactionToSlack,
} from "../../slack/slack-chat-mirror.js";
import { withAttachmentUploads } from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { type AgentCall, agentToolRejected, callerAgent } from "../agent-tools.js";
import { reactionNamed } from "../reaction-emoji.js";
import { bodyFiles, type EmbedTerms, unclosedEmbedRefusal } from "./inbox.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { chatAnswerWords } from "./manager-chat-line.js";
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
    "The id of the thread's parent message.",
  ),
  limit: LIMIT,
  cursor: CURSOR,
  oldest: OLDEST,
  latest: LATEST,
  response_format: FORMAT,
});

const SEARCH_CHAT_INPUT = Schema.Struct({
  keywords: Schema.optionalKey(
    describeWire(Schema.String, "Words every result holds, in any case."),
  ),
  filters: Schema.optionalKey(
    Schema.Struct({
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
    "Read a thread of your chat: its parent message and all replies, oldest first. Use " +
    "chat_read_messages or chat_search to find message ids. Use chat_send with thread_ts to " +
    "reply to a thread.",
  inputSchema: READ_THREAD_INPUT,
} as const;

export const SEARCH_CHAT_TOOL = {
  name: AGENT_TOOL.SEARCH_CHAT,
  description:
    "Search your chat's messages, thread replies included, by keywords and filters. Use " +
    "chat_read_thread with message_id to read a result's thread.",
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

function reactionsShown(given: readonly ManagerChatReactionGiven[] | undefined) {
  if (given === undefined || given.length === 0) return undefined;
  const users = new Map<string, string[]>();

  for (const reaction of given) {
    const named = users.get(reaction.kind) ?? [];
    named.push(
      reaction.reactorKind === MANAGER_CHAT_AUTHOR.AGENT ? YOU : (reaction.reactorName ?? ""),
    );
    users.set(reaction.kind, named);
  }

  return {
    reactions: [...users].map(([name, by]) => ({ name, count: by.length, users: by })),
  };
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
  message: ManagerChatMessage,
  format: string | undefined,
  replies: ManagerChatReplies | undefined,
  reactions: readonly ManagerChatReactionGiven[] | undefined,
  answer: string | undefined,
): WireRecord {
  const from = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT ? YOU : message.authorName;
  const thread = message.threadRoot === null ? undefined : { thread_ts: message.threadRoot };

  const concise = {
    message_id: message.id,
    from,
    ...(answer === undefined ? undefined : { answer }),
    text: message.text,
    ...mediaShown(message),
    ...thread,
    ...(message.editedAt === null ? undefined : { edited: true }),
    ...reactionsShown(reactions),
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

function windowOf(
  oldest: string | undefined,
  latest: string | undefined,
): Result.Result<{ readonly after?: Date; readonly before?: Date }, string> {
  const after = timeOf("oldest", oldest);

  if (Result.isFailure(after)) return Result.fail(after.failure);
  const before = timeOf("latest", latest);

  if (Result.isFailure(before)) return Result.fail(before.failure);

  return Result.succeed({
    ...(after.success === undefined ? undefined : { after: after.success }),
    ...(before.success === undefined ? undefined : { before: before.success }),
  });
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

function answerOf(
  message: ManagerChatMessage,
  answers: ReadonlyMap<string, ChatAnswer>,
): string | undefined {
  const answer = message.inboxMessageId === null ? undefined : answers.get(message.inboxMessageId);

  return answer === undefined ? undefined : chatAnswerWords(answer.ask, answer.answers);
}

const answered = (
  owner: ChatOwner,
  messages: readonly ManagerChatMessage[],
  format: string | undefined,
  next: string | undefined,
) =>
  Effect.map(
    Effect.all(
      {
        replies: Effect.flatMap(memberDb(owner.userId), (db) =>
          readManagerChatReplies(
            db,
            owner.agentId,
            messages.flatMap((message) => (message.threadRoot === null ? [message.id] : [])),
          ),
        ),
        reactions: readManagerChatReactions(
          owner.userId,
          owner.agentId,
          messages.map((message) => message.id),
        ),
        answers: Effect.flatMap(memberDb(owner.userId), (db) =>
          readChatAnswers(
            db,
            owner.agentId,
            messages.flatMap((message) =>
              message.inboxMessageId === null ? [] : [message.inboxMessageId],
            ),
          ),
        ),
      },
      { concurrency: "unbounded" },
    ),
    ({ replies, reactions, answers }): WireRecord => ({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      messages: messages.map((message) =>
        shown(
          message,
          format,
          replies.get(message.id),
          reactions.get(message.id),
          answerOf(message, answers),
        ),
      ),
      ...(next === undefined ? undefined : { next_cursor: next }),
    }),
  );

export function runReadChatMessages(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return readChatWith(call, input, Schema.decodeUnknownResult(READ_CHAT_INPUT), (owner, read) => {
    const window = windowOf(read.oldest, read.latest);
    const from = cursorOf(read.cursor);

    if (Result.isFailure(window)) return Effect.succeed(agentToolRejected(window.failure));

    if (Result.isFailure(from)) return Effect.succeed(agentToolRejected(from.failure));
    const limit = read.limit ?? CHAT_LIMIT.DEFAULT;

    return Effect.flatMap(
      Effect.flatMap(memberDb(owner.userId), (db) =>
        queryManagerChat(db, owner.agentId, {
          top: true,
          ...(window.success.after === undefined ? undefined : { sentAfter: window.success.after }),
          ...(window.success.before === undefined
            ? undefined
            : { sentBefore: window.success.before }),
          ...(from.success === 0 ? undefined : { beforeSeq: from.success }),
          limit,
        }),
      ),
      (messages) => {
        const last = messages.at(-1);
        const next = messages.length === limit && last !== undefined ? String(last.seq) : undefined;

        return answered(owner, messages, read.response_format, next);
      },
    );
  });
}

export function runReadChatThread(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return readChatWith(call, input, Schema.decodeUnknownResult(READ_THREAD_INPUT), (owner, read) => {
    const window = windowOf(read.oldest, read.latest);
    const from = cursorOf(read.cursor);

    if (Result.isFailure(window)) return Effect.succeed(agentToolRejected(window.failure));

    if (Result.isFailure(from)) return Effect.succeed(agentToolRejected(from.failure));

    return Effect.gen(function* () {
      const named = yield* readManagerChatMessage(
        yield* memberDb(owner.userId),
        owner.agentId,
        read.message_id,
      );

      if (Option.isNone(named)) return agentToolRejected(CHAT_REFUSAL.UNKNOWN(read.message_id));
      const root = named.value.threadRoot ?? named.value.id;

      const [parent, ...replies] = yield* readManagerChatThread(
        yield* memberDb(owner.userId),
        owner.agentId,
        root,
      );

      const { after, before } = window.success;

      const inWindow = replies.filter(
        (reply) =>
          (after === undefined || reply.createdAt >= after) &&
          (before === undefined || reply.createdAt <= before),
      );

      const limit = read.limit ?? CHAT_LIMIT.DEFAULT;
      const page = inWindow.slice(from.success, from.success + limit);
      const more = from.success + limit < inWindow.length;

      return yield* answered(
        owner,
        [...(parent === undefined || from.success > 0 ? [] : [parent]), ...page],
        read.response_format,
        more ? String(from.success + limit) : undefined,
      );
    });
  });
}

function scoreOf(message: ManagerChatMessage, keywords: readonly string[]): number {
  const words = message.text.toLowerCase();

  return keywords.reduce((sum, keyword) => sum + words.split(keyword).length - 1, 0);
}

export function runSearchChat(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return readChatWith(call, input, Schema.decodeUnknownResult(SEARCH_CHAT_INPUT), (owner, read) => {
    const filters = read.filters ?? {};
    const window = windowOf(filters.after, filters.before);
    const from = cursorOf(read.cursor);

    if (Result.isFailure(window)) return Effect.succeed(agentToolRejected(window.failure));

    if (Result.isFailure(from)) return Effect.succeed(agentToolRejected(from.failure));

    const keywords = (read.keywords ?? "")
      .toLowerCase()
      .split(/\s+/u)
      .filter((word) => word !== "");

    const named = filters.from?.trim().toLowerCase();

    const sender =
      named === undefined || named === ""
        ? undefined
        : named === ME || named === YOU
          ? ({ manager: true } as const)
          : ({ manager: false, name: named } as const);

    const limit = read.limit ?? CHAT_LIMIT.DEFAULT;

    const filtered = {
      words: keywords,
      ...(sender === undefined ? undefined : { from: sender }),
      ...(filters.is_thread === undefined ? undefined : { top: !filters.is_thread }),
      ...(window.success.after === undefined ? undefined : { sentAfter: window.success.after }),
      ...(window.success.before === undefined ? undefined : { sentBefore: window.success.before }),
    };

    if (read.sort === SEARCH_SORT.TIMESTAMP || keywords.length === 0) {
      return Effect.flatMap(
        Effect.flatMap(memberDb(owner.userId), (db) =>
          queryManagerChat(db, owner.agentId, {
            ...filtered,
            offset: from.success,
            limit: limit + 1,
          }),
        ),
        (found) =>
          answered(
            owner,
            found.slice(0, limit),
            read.response_format,
            found.length > limit ? String(from.success + limit) : undefined,
          ),
      );
    }

    return Effect.flatMap(
      Effect.flatMap(memberDb(owner.userId), (db) =>
        queryManagerChat(db, owner.agentId, { ...filtered, limit: SEARCH_POOL + 1 }),
      ),
      (found) => {
        const pool = found.slice(0, SEARCH_POOL);
        const ranked = pool.toSorted((a, b) => scoreOf(b, keywords) - scoreOf(a, keywords));
        const page = ranked.slice(from.success, from.success + limit);
        const more = from.success + limit < ranked.length;

        return Effect.map(
          answered(
            owner,
            page,
            read.response_format,
            more ? String(from.success + limit) : undefined,
          ),
          (answer): WireRecord =>
            found.length > SEARCH_POOL ? { ...answer, note: SEARCH_POOL_NOTE } : answer,
        );
      },
    );
  });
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
