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
  type InboxField,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  knownAsk,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { agentInboxItemOfKey, inboxItemWaitsOn } from "../inbox/inbox-store.js";
import type { SlackBlock } from "./slack-bot.js";
import { slackMarkdownBlock } from "./slack-markdown.js";
import { askControls, settledLine } from "./thread-dms.js";

const DETAIL_CHARS = 2_000;

const UNNAMED_ANSWERER = "A former member";

const REPLY_TO_ANSWER = "Reply in this thread to answer.";

const CHAT_ASK_DO_REPLIES = [INBOX_REPLY.DONE] as const;

const findOpenChatAskInThread = SqlSchema.findOneOption({
  Request: Schema.Struct({
    agentId: Schema.String,
    channelId: Schema.String,
    root: Schema.String,
    before: Schema.String,
  }),
  Result: Schema.Struct({ itemId: Schema.String }),
  execute: ({ agentId, channelId, root, before }) =>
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
            sql`${slackChatMessage.ts}::numeric < ${before}::numeric`,
          ),
        )
        .orderBy(desc(inboxItem.postedAt))
        .limit(1),
    ),
});

function contextBlock(line: string): SlackBlock {
  return { type: "context", elements: [{ type: "plain_text", text: line }] };
}

function fieldLine(field: InboxField): string {
  const options = field.options ?? [];

  return options.length === 0 ? `• ${field.label}` : `• ${field.label}: ${options.join(" / ")}`;
}

function askDetailLines(ask: InboxReadAsk): readonly string[] {
  const known = knownAsk(ask);

  if (known?.type === INBOX_ASK.DO) return known.steps.map((step, at) => `${at + 1}. ${step}`);

  if (known?.type === INBOX_ASK.ANSWER) return (known.fields ?? []).map(fieldLine);

  if (known?.type !== INBOX_ASK.DECIDE) return [];

  return known.options.flatMap(({ label, detail }) =>
    detail === undefined || detail.trim() === "" ? [] : [`• **${label}**: ${detail}`],
  );
}

function askMessageOf(item: InboxItem): InboxMessage | undefined {
  return (item.thread ?? []).findLast((message) => message.ask !== undefined);
}

function answeredLine(item: InboxItem, asked: InboxMessage): string {
  const thread = item.thread ?? [];
  const answer = thread.findLast((message) => message.answers?.ask === asked.id);
  const name = item.answeredBy?.name ?? UNNAMED_ANSWERER;

  if (answer?.answers === undefined) return `${name}: ${settledLine(INBOX_ASK_STATUS.ANSWERED)}`;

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
  at: { readonly channelId: string; readonly root: string; readonly before: string },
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

export function chatAskSettled(
  manager: { readonly userId: string; readonly id: string },
  messageId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(
    chatAskOf(manager, messageId),
    Option.exists((item) => askMessageOf(item)?.ask?.status !== INBOX_ASK_STATUS.OPEN),
  );
}

export function chatAskBlocks(item: InboxItem): readonly SlackBlock[] {
  const asked = askMessageOf(item);

  if (asked?.ask === undefined) return [];
  const { status } = asked.ask;
  const lines = askDetailLines(asked.ask);
  const details = lines.length === 0 ? [] : [slackMarkdownBlock(lines.join("\n"), DETAIL_CHARS)];

  if (status === INBOX_ASK_STATUS.ANSWERED) {
    return [...details, contextBlock(answeredLine(item, asked))];
  }

  if (status !== INBOX_ASK_STATUS.OPEN) return [...details, contextBlock(settledLine(status))];
  const controls = askControls(item.id, asked, CHAT_ASK_DO_REPLIES);

  const actions =
    controls.buttons.length === 0 ? [] : [{ type: "actions", elements: controls.buttons }];

  const takesButtons = knownAsk(asked.ask)?.type !== INBOX_ASK.ANSWER && actions.length > 0;

  return [
    ...details,
    ...controls.blocks,
    ...actions,
    ...(takesButtons ? [] : [contextBlock(REPLY_TO_ANSWER)]),
  ];
}
