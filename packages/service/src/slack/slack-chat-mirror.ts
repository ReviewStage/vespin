import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { slackThreadOfChatRoot } from "@repo/database/models/slack-installation-store";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Option } from "effect";
import { agentLink } from "../agents/written-mentions.js";
import { logStoreFailure } from "../http/store-failure.js";
import { SlackBot } from "./slack-bot.js";
import { slackClipped, slackMarkdownBlock, slackOpenInBlock } from "./slack-markdown.js";
import { withSlackMentions } from "./slack-message-tool.js";
import type { SlackSender } from "./slack-sender.js";

const NOTIFICATION_CHARS = 2_500;

const SLACK_NAME_CHARS = 80;

const SLACK_CONTROL = /<([!@#][^<>]*)>/gu;

const ASK_WAITS = `_This asks for an answer in ${PRODUCT_NAME}._`;

export type ChatReplyAuthor =
  | { readonly member: string }
  | { readonly manager: true; readonly asks: boolean };

function memberSender(name: string): SlackSender {
  const suffix = ` (${PRODUCT_NAME})`;

  return { name: `${name.slice(0, SLACK_NAME_CHARS - suffix.length).trimEnd()}${suffix}` };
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

    const bot =
      "member" in author
        ? yield* slack.forWorkspace(thread.value.organizationId)
        : yield* slack.forAgent(manager);

    if (!bot.connected) return false;
    const sender = "member" in author ? memberSender(author.member) : undefined;
    const asks = "manager" in author && author.asks;
    const plain = text.replaceAll(SLACK_CONTROL, "$1");
    const mentioned = yield* withSlackMentions(bot, thread.value.organizationId, plain);
    const words = asks ? `${mentioned}\n\n${ASK_WAITS}` : mentioned;

    const opener =
      "manager" in author
        ? yield* agentLink(manager.userId, manager.organizationId, manager.id).pipe(
            Effect.map((link) => [slackOpenInBlock(link)]),
            Effect.tapError(logStoreFailure),
            Effect.orElseSucceed(() => []),
          )
        : [];

    const posted = yield* bot.reply(thread.value.channelId, thread.value.threadTs, {
      text: slackClipped(words, NOTIFICATION_CHARS),
      blocks: [slackMarkdownBlock(words), ...opener],
      ...(sender === undefined ? undefined : { sender }),
    });

    return Option.isSome(posted);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}
