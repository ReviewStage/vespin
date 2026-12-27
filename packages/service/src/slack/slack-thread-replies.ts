import { LIMIT_REACHED_WORDS } from "@repo/features/agent-failure-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { escapeHtmlText } from "@repo/features/text-escape";
import { Effect, Predicate } from "effect";
import { HOSTED_API_ERROR } from "../http/http.js";
import type { SlackMessageContent, SlackWorkspaceBot } from "./slack-bot.js";

export function told(
  bot: SlackWorkspaceBot,
  channel: string,
  thread: string,
  content: SlackMessageContent,
) {
  return bot.reply(channel, thread, content).pipe(
    Effect.asVoid,
    Effect.catch((failure) =>
      Effect.logWarning("the Slack bot could not reply in a thread", {
        failure: failure.message,
      }),
    ),
  );
}

export function plainReply(text: string): SlackMessageContent {
  return {
    text,
    blocks: [{ type: "section", text: { type: "mrkdwn", text: escapeHtmlText(text) } }],
  };
}

export function refusalReply(what: string, cause: unknown): SlackMessageContent {
  const slug =
    Predicate.isObjectOrArray(cause) && "error" in cause ? String(cause.error) : "model_refused";

  if (slug === HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED) return plainReply(LIMIT_REACHED_WORDS);

  return plainReply(`${PRODUCT_NAME} couldn't ${what} (${slug}).`);
}
