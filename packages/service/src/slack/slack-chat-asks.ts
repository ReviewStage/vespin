import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { Database } from "@repo/database/core/query";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { slackChatMessage } from "@repo/database/schemas/slack-installation";
import {
  answerWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  knownAsk,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { agentInboxItemOfKey, inboxItemWaitsOn } from "../inbox/inbox-store.js";
import type { SlackBlock } from "./slack-bot.js";
import { slackClipped } from "./slack-markdown.js";
import { askControls, settledLine } from "./thread-dms.js";

const ANSWER_WORDS_CHARS = 300;

const UNNAMED_ANSWERER = "A former member";

const REPLY_TO_ANSWER = "Reply in this thread to answer.";

const CHAT_ASK_DO_REPLIES = [INBOX_REPLY.DONE] as const;

const findOpenChatAskInThread = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, channelId: Schema.String, root: Schema.String }),
  Result: Schema.Struct({ itemId: Schema.String }),
  execute: ({ agentId, channelId, root }) =>
    Database.use((db) =>
      db
        .select({ itemId: inboxItem.id })
        .from(inboxItem)
        .innerJoin(
          slackChatMessage,
          and(
            eq(slackChatMessage.agentId, inboxItem.agentId),
            eq(slackChatMessage.chatId, inboxItem.key),
          ),
        )
        .innerJoin(
          inboxMessage,
          and(eq(inboxMessage.agentId, inboxItem.agentId), eq(inboxMessage.chatId, inboxItem.key)),
        )
        .where(
          and(
            eq(inboxItem.agentId, agentId),
            eq(inboxItem.status, INBOX_STATUS.OPEN),
            eq(slackChatMessage.channelId, channelId),
            sql`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId}) = ${root}`,
          ),
        )
        .orderBy(desc(inboxItem.postedAt))
        .limit(1),
    ),
});

function contextBlock(line: string): SlackBlock {
  return { type: "context", elements: [{ type: "plain_text", text: line }] };
}

function askMessageOf(item: InboxItem): InboxMessage | undefined {
  return (item.thread ?? []).findLast((message) => message.ask !== undefined);
}

function answeredLine(item: InboxItem, asked: InboxMessage): string {
  const thread = item.thread ?? [];
  const answer = thread.findLast((message) => message.answers?.ask === asked.id);
  const name = item.answeredBy?.name ?? UNNAMED_ANSWERER;

  if (answer?.answers === undefined) return `${name}: ${settledLine(INBOX_ASK_STATUS.ANSWERED)}`;
  const words = answer.text.replace(/\s+/gu, " ").trim();

  if (answer.answers.reply === INBOX_REPLY.ANSWERED && words !== "") {
    return `${name}: ${slackClipped(words, ANSWER_WORDS_CHARS)}`;
  }

  return `${name}: ${answerWords(threadAnswered(thread, answer.answers))}`;
}

export function slackAnswerer(
  itemId: string,
  linked: Option.Option<string>,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(inboxItemWaitsOn(itemId), (waitsOn) =>
    Option.filter(waitsOn, (member) => Option.contains(linked, member)),
  );
}

export function openChatAskInSlackThread(
  agentId: string,
  at: { readonly channelId: string; readonly root: string },
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findOpenChatAskInThread({ agentId, ...at }),
    Option.map((row) => row.itemId),
  );
}

export function chatAskOf(
  manager: { readonly userId: string; readonly id: string },
  messageId: string,
): Effect.Effect<Option.Option<InboxItem>, StoreFailure, DatabaseServices> {
  return Effect.map(
    agentInboxItemOfKey({ userId: manager.userId, agentId: manager.id }, messageId),
    Option.filter((item) => askMessageOf(item) !== undefined),
  );
}

export function chatAskBlocks(item: InboxItem): readonly SlackBlock[] {
  const asked = askMessageOf(item);

  if (asked?.ask === undefined) return [];
  const { status } = asked.ask;

  if (status === INBOX_ASK_STATUS.ANSWERED) return [contextBlock(answeredLine(item, asked))];

  if (status !== INBOX_ASK_STATUS.OPEN) return [contextBlock(settledLine(status))];
  const controls = askControls(item.id, asked, CHAT_ASK_DO_REPLIES);

  const actions =
    controls.buttons.length === 0 ? [] : [{ type: "actions", elements: controls.buttons }];

  const takesButtons = knownAsk(asked.ask)?.type !== INBOX_ASK.ANSWER && actions.length > 0;

  return [...controls.blocks, ...actions, ...(takesButtons ? [] : [contextBlock(REPLY_TO_ANSWER)])];
}
