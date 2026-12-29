import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type SlackThread,
  sharedBotThreadOf,
} from "@repo/database/models/slack-installation-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import type { SlackBotService, SlackWorkspaceBot } from "./slack-bot.js";

export interface SlackPlace {
  readonly channelId?: string | undefined;
  readonly ts: string;
}

export interface SlackThreadBot {
  readonly bot: SlackWorkspaceBot;
  readonly sharedThread: Option.Option<SlackThread>;
}

export const slackThreadBot = Effect.fn("web/slackThreadBot")(function* (
  slack: SlackBotService,
  agent: Agent,
  place: SlackPlace | undefined,
): Effect.fn.Return<SlackThreadBot, StoreFailure, DatabaseServices> {
  const sharedThread =
    place === undefined || agent.kind !== AGENT_KIND.MANAGER
      ? Option.none<SlackThread>()
      : yield* sharedBotThreadOf({ agentId: agent.id, ...place });

  const bot = Option.isSome(sharedThread)
    ? yield* slack.forWorkspace(agent.organizationId)
    : yield* slack.forAgent(agent);

  return { bot, sharedThread };
});
