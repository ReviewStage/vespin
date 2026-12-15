import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import {
  type ManagerChatMessage,
  type ManagerChatReplies,
  queryManagerChat,
  readManagerChatMessage,
  readManagerChatReplies,
  readManagerChatThread,
} from "@repo/database/models/manager-chat-messages";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_STATUS, type InboxItem, openAskOf } from "@repo/features/inbox-wire";
import { chatAsksByMessage } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  MANAGER_CHAT_READING_BOUNDS,
  type ManagerChatReadingAnswer,
  type ManagerChatReadingAsked,
  type ManagerChatReadingMessage,
} from "@repo/features/manager-chat-reading-wire";
import { agentName } from "@repo/features/model-label";
import { Effect, Option } from "effect";
import { type ChatAnswer, memberAgentInboxItems, readChatAnswers } from "../inbox/inbox-store.js";
import { chatAnswerWords } from "./coder-host/manager-chat-line.js";

export const MANAGER_CHAT_READING_REFUSAL = {
  NO_MANAGER: "no-manager",
  NO_THREAD: "no-thread",
} as const;

type ManagerChatReadingRefusal =
  (typeof MANAGER_CHAT_READING_REFUSAL)[keyof typeof MANAGER_CHAT_READING_REFUSAL];

export type ManagerChatReading =
  | { readonly read: ManagerChatReadingAnswer }
  | { readonly refused: ManagerChatReadingRefusal };

const YOU = "you";

interface ReadingContext {
  readonly userId: string;
  readonly agentId: string;
  readonly managerName: string;
}

function shownAsk(item: InboxItem): NonNullable<ManagerChatReadingMessage["ask"]> {
  const thread = item.thread ?? [];
  const open = item.status === INBOX_STATUS.OPEN ? openAskOf(thread) : undefined;
  const latest = open?.message ?? thread.findLast((message) => message.ask !== undefined);

  return {
    threadId: item.id,
    open: open !== undefined,
    ...(open === undefined ? undefined : { askId: open.message.id }),
    ...(latest?.ask === undefined ? undefined : { ask: latest.ask }),
  };
}

function answerOf(
  message: ManagerChatMessage,
  answers: ReadonlyMap<string, ChatAnswer>,
): string | undefined {
  const answer = message.inboxMessageId === null ? undefined : answers.get(message.inboxMessageId);

  return answer === undefined ? undefined : chatAnswerWords(answer.ask, answer.answers);
}

function isWordless(message: ManagerChatMessage, answer: string | undefined): boolean {
  return message.text.trim() === "" && message.attachments.length === 0 && answer === undefined;
}

function shownMessage(
  context: ReadingContext,
  message: ManagerChatMessage,
  answer: string | undefined,
  replies: ManagerChatReplies | undefined,
  asked: InboxItem | undefined,
): ManagerChatReadingMessage {
  const fromManager = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const own = !fromManager && message.authorUserId === context.userId;

  return {
    id: message.id,
    fromManager,
    from: fromManager ? context.managerName : own ? YOU : message.authorName,
    ...(fromManager || message.authorUserId === null
      ? undefined
      : { fromUserId: message.authorUserId }),
    text: message.text,
    at: message.createdAt.toISOString(),
    ...(message.editedAt === null ? undefined : { editedAt: message.editedAt.toISOString() }),
    ...(message.threadRoot === null
      ? { replyCount: replies?.count ?? 0 }
      : { threadRoot: message.threadRoot }),
    ...(replies === undefined ? undefined : { latestReplyAt: replies.latestAt.toISOString() }),
    ...(message.attachments.length === 0 ? undefined : { files: message.attachments.length }),
    ...(answer === undefined ? undefined : { answer }),
    ...(asked === undefined ? undefined : { ask: shownAsk(asked) }),
  };
}

const shownMessages = (context: ReadingContext, messages: readonly ManagerChatMessage[]) =>
  Effect.map(
    Effect.all(
      {
        replies: readManagerChatReplies(
          context.userId,
          context.agentId,
          messages.flatMap((message) => (message.threadRoot === null ? [message.id] : [])),
        ),
        answers: readChatAnswers(
          context.userId,
          context.agentId,
          messages.flatMap((message) =>
            message.inboxMessageId === null ? [] : [message.inboxMessageId],
          ),
        ),
        asks: Effect.map(memberAgentInboxItems(context.userId, context.agentId), (items) =>
          chatAsksByMessage(items, context.agentId),
        ),
      },
      { concurrency: "unbounded" },
    ),
    ({ replies, answers, asks }) =>
      messages.flatMap((message) => {
        const answer = answerOf(message, answers);

        return isWordless(message, answer)
          ? []
          : [shownMessage(context, message, answer, replies.get(message.id), asks.get(message.id))];
      }),
  );

const chatPage = (context: ReadingContext, before: number | undefined, limit: number) =>
  Effect.flatMap(
    queryManagerChat(context.userId, context.agentId, {
      top: true,
      ...(before === undefined ? undefined : { beforeSeq: before }),
      limit: limit + 1,
    }),
    (found) => {
      const page = found.slice(0, limit);
      const oldest = page.at(-1);
      const more = found.length > limit && oldest !== undefined;

      return Effect.map(
        shownMessages(context, page),
        (messages): ManagerChatReading => ({
          read: {
            agentId: context.agentId,
            messages,
            ...(more ? { nextCursor: String(oldest.seq) } : undefined),
          },
        }),
      );
    },
  );

const threadPage = (
  context: ReadingContext,
  named: string,
  before: number | undefined,
  limit: number,
) =>
  Effect.gen(function* () {
    const message = yield* readManagerChatMessage(context.userId, context.agentId, named);

    if (Option.isNone(message)) {
      return { refused: MANAGER_CHAT_READING_REFUSAL.NO_THREAD } satisfies ManagerChatReading;
    }

    const rootId = message.value.threadRoot ?? message.value.id;
    const thread = yield* readManagerChatThread(context.userId, context.agentId, rootId);
    const root = thread.find((each) => each.id === rootId);

    const replies = thread
      .filter((each) => each.id !== rootId && (before === undefined || each.seq < before))
      .toReversed();

    const page = replies.slice(0, limit);
    const oldest = page.at(-1);
    const more = replies.length > limit && oldest !== undefined;
    const shown = yield* shownMessages(context, root === undefined ? page : [root, ...page]);
    const shownRoot = shown.find((each) => each.id === rootId);

    return {
      read: {
        agentId: context.agentId,
        ...(shownRoot === undefined ? undefined : { root: shownRoot }),
        messages: shown.filter((each) => each.id !== rootId),
        ...(more ? { nextCursor: String(oldest.seq) } : undefined),
      },
    } satisfies ManagerChatReading;
  });

export function readManagerChatAsMember(
  userId: string,
  agentId: string,
  asked: ManagerChatReadingAsked,
): Effect.Effect<ManagerChatReading, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const manager = yield* readVisibleAgent(userId, agentId);

    if (Option.isNone(manager) || manager.value.kind !== AGENT_KIND.MANAGER) {
      return { refused: MANAGER_CHAT_READING_REFUSAL.NO_MANAGER } satisfies ManagerChatReading;
    }

    const context: ReadingContext = {
      userId,
      agentId,
      managerName: agentName(manager.value),
    };

    const before = asked.cursor === undefined ? undefined : Number(asked.cursor);
    const limit = asked.limit ?? MANAGER_CHAT_READING_BOUNDS.DEFAULT_LIMIT;

    return asked.threadRoot === undefined
      ? yield* chatPage(context, before, limit)
      : yield* threadPage(context, asked.threadRoot, before, limit);
  });
}
