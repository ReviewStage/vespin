import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  recordSlackChatMessage,
  slackPostOfChatMessage,
  slackThreadOfChatRoot,
} from "@repo/database/models/slack-installation-store";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Option } from "effect";
import { agentLink } from "../agents/written-mentions.js";
import { logStoreFailure } from "../http/store-failure.js";
import { SlackBot, type SlackMessageContent, type SlackWorkspaceBot } from "./slack-bot.js";
import { slackClipped, slackMarkdownBlock, slackOpenInBlock } from "./slack-markdown.js";
import { withSlackMentions } from "./slack-message-tool.js";
import type { SlackSender } from "./slack-sender.js";

const NOTIFICATION_CHARS = 2_500;

const SLACK_NAME_CHARS = 80;

const SLACK_CONTROL = /<([!@#][^<>]*)>/gu;

const ASK_WAITS = `_This asks for an answer in ${PRODUCT_NAME}._`;

export type ChatReplyAuthor =
  | { readonly member: string }
  | { readonly manager: true; readonly asks: boolean; readonly messageId: string };

function memberSender(name: string): SlackSender {
  const suffix = ` (${PRODUCT_NAME})`;

  return { name: `${name.slice(0, SLACK_NAME_CHARS - suffix.length).trimEnd()}${suffix}` };
}

function managerOpener(manager: Agent) {
  return agentLink(manager.userId, manager.organizationId, manager.id).pipe(
    Effect.map((link) => [slackOpenInBlock(link)]),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => []),
  );
}

function chatReplyContent(
  bot: SlackWorkspaceBot,
  organizationId: string,
  manager: Agent,
  text: string,
  author: ChatReplyAuthor,
): Effect.Effect<SlackMessageContent, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const sender = "member" in author ? memberSender(author.member) : undefined;
    const asks = "manager" in author && author.asks;
    const plain = text.replaceAll(SLACK_CONTROL, "$1");
    const mentioned = yield* withSlackMentions(bot, organizationId, plain);
    const words = asks ? `${mentioned}\n\n${ASK_WAITS}` : mentioned;
    const opener = "manager" in author ? yield* managerOpener(manager) : [];

    return {
      text: slackClipped(words, NOTIFICATION_CHARS),
      blocks: [slackMarkdownBlock(words), ...opener],
      ...(sender === undefined ? undefined : { sender }),
    };
  });
}

export function postChatReplyToSlack(
  manager: Agent,
  threadRoot: string,
  text: string,
  author: ChatReplyAuthor,
): Effect.Effect<boolean, never, SlackBot | DatabaseServices> {
  return Effect.gen(function* () {
    const thread = yield* slackThreadOfChatRoot(manager.id, threadRoot);

    if (Option.isNone(thread) || text.trim() === "") return false;
    const slack = yield* SlackBot;
    const { organizationId, channelId, threadTs } = thread.value;

    const bot =
      "member" in author
        ? yield* slack.forWorkspace(organizationId)
        : yield* slack.forAgent(manager);

    if (!bot.connected) return false;
    const content = yield* chatReplyContent(bot, organizationId, manager, text, author);
    const posted = yield* bot.reply(channelId, threadTs, content);

    if (Option.isSome(posted) && "manager" in author) {
      yield* recordSlackChatMessage({
        agentId: manager.id,
        chatId: author.messageId,
        organizationId,
        channelId: posted.value.channel,
        ts: posted.value.ts,
      }).pipe(Effect.tapError(logStoreFailure), Effect.ignore);
    }

    return Option.isSome(posted);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}

export function editChatReplyInSlack(
  manager: Agent,
  messageId: string,
  text: string,
): Effect.Effect<boolean, never, SlackBot | DatabaseServices> {
  return Effect.gen(function* () {
    const post = yield* slackPostOfChatMessage(manager.id, messageId);

    if (Option.isNone(post)) return false;
    const bot = yield* (yield* SlackBot).forAgent(manager);

    if (!bot.connected) return false;
    const { organizationId, channelId, ts } = post.value;

    const content = yield* chatReplyContent(bot, organizationId, manager, text, {
      manager: true,
      asks: false,
      messageId,
    });

    yield* bot.update(channelId, ts, content);

    return true;
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}
