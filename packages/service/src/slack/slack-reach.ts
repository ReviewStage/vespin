import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  currentSlackThread,
  holdsSlackThreadIn,
  type SlackThread,
} from "@repo/database/models/slack-installation-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { slackChannelNamed } from "@repo/features/slack-bot-wire";
import { Effect, Option, Result } from "effect";
import { SlackBot, type SlackTeammate, type SlackWorkspaceBot } from "./slack-bot.js";
import { reachedChannels } from "./slack-channels.js";
import { type SlackPlace, slackThreadBot } from "./slack-thread-bot.js";

export const SLACK_REACH_REFUSAL = {
  NOT_CONNECTED:
    "Refused: your workspace has not connected the Slack bot; an owner or admin connects it under Settings.",
  MANAGER_NOT_CONNECTED:
    "Refused: you speak in Slack only through your own Slack app, and it is not connected; a member connects it in your settings.",
  UNREACHABLE: "Refused: Slack did not answer; try again in a minute.",
  NOT_IN_CHANNEL: `Refused: the Slack bot is not in that channel. ${AGENT_TOOL.LIST_SLACK_CHANNELS} marks where it is as joined; ask a person to add the bot to the channel.`,
  MANAGER_NOT_IN_CHANNEL:
    "Refused: Slack answered not_in_channel: invite the Manager's bot to the channel.",
  PRIVATE_CHANNEL:
    "Refused: that channel is private, and the workspace's shared Slack bot reads no private channel for an agent; a Manager reads one only through its own Slack app, invited there.",
} as const;

export type SlackReachRefusal = (typeof SLACK_REACH_REFUSAL)[keyof typeof SLACK_REACH_REFUSAL];

export interface SlackReach {
  readonly bot: SlackWorkspaceBot;
  readonly ownApp: boolean;
  readonly agent: Agent;
  readonly botUserId: string | undefined;
  readonly thread: Option.Option<SlackThread>;
}

export interface ReachedChannel {
  readonly id: string;
  readonly name?: string;
}

export const SLACK_USE = { POST: "post", REACT: "react", READ: "read" } as const;

type SlackUse = (typeof SLACK_USE)[keyof typeof SLACK_USE];

const SLACK_CHANNEL_ID = /^[CDG][A-Z0-9]+$/u;

export const slackReaderOf = Effect.fn("web/slackReaderOf")(function* (
  agent: Agent,
  place: SlackPlace | undefined,
): Effect.fn.Return<SlackWorkspaceBot, StoreFailure, SlackBot | DatabaseServices> {
  const slack = yield* SlackBot;
  const { bot } = yield* slackThreadBot(slack, agent, place);

  return bot.connected ? bot : yield* slack.forWorkspace(agent.organizationId);
});

export const reachSlack = Effect.fn("web/reachSlack")(function* (
  agent: Agent,
  use: SlackUse,
  named?: { readonly channel?: string | undefined; readonly ts: string | undefined },
): Effect.fn.Return<
  Result.Result<SlackReach, SlackReachRefusal>,
  StoreFailure,
  SlackBot | DatabaseServices
> {
  const slack = yield* SlackBot;

  const { bot: speaking, sharedThread } = yield* slackThreadBot(
    slack,
    agent,
    named?.ts === undefined
      ? undefined
      : {
          channelId: SLACK_CHANNEL_ID.test(named.channel ?? "") ? named.channel : undefined,
          ts: named.ts,
        },
  );

  const manager = agent.kind === AGENT_KIND.MANAGER;

  const bot =
    use === SLACK_USE.READ && !speaking.connected
      ? yield* slack.forWorkspace(agent.organizationId)
      : speaking;

  if (!bot.connected) {
    return Result.fail(
      manager && use !== SLACK_USE.READ
        ? SLACK_REACH_REFUSAL.MANAGER_NOT_CONNECTED
        : SLACK_REACH_REFUSAL.NOT_CONNECTED,
    );
  }

  const team = yield* bot.team.pipe(
    Effect.map(Option.some),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning("The Slack bot could not read its team", failure.message),
        Option.none(),
      ),
    ),
  );

  if (Option.isNone(team)) return Result.fail(SLACK_REACH_REFUSAL.UNREACHABLE);
  const thread = manager ? sharedThread : yield* currentSlackThread(agent.id);

  return Result.succeed({
    bot,
    ownApp: manager && speaking.connected && Option.isNone(sharedThread),
    agent,
    botUserId: team.value.botUserId,
    thread,
  });
});

export const reachChannel = Effect.fn("web/reachSlackChannel")(function* (
  reach: SlackReach,
  named: string,
  use: SlackUse,
  threadTs?: string,
): Effect.fn.Return<
  Result.Result<ReachedChannel, SlackReachRefusal>,
  StoreFailure,
  DatabaseServices
> {
  const place = { agentId: reach.agent.id, channelId: named };
  const manager = reach.agent.kind === AGENT_KIND.MANAGER;

  const sharedThread = manager ? Option.getOrUndefined(reach.thread) : undefined;

  if (sharedThread?.channelId === named) return Result.succeed({ id: named });

  const throughSharedBot = manager && !reach.ownApp;

  const held =
    use === SLACK_USE.READ
      ? threadTs !== undefined &&
        !throughSharedBot &&
        (yield* holdsSlackThreadIn({ ...place, threadTs }))
      : yield* holdsSlackThreadIn({ ...place, threadTs: null });

  const mayJoin = use === SLACK_USE.POST && reach.ownApp;

  if (held && !mayJoin) return Result.succeed({ id: named });
  const listed = yield* reachedChannels(reach.bot);

  const channel = slackChannelNamed(
    Option.getOrElse(listed, () => []),
    named,
  );

  if (held && channel === undefined) return Result.succeed({ id: named });

  if (Option.isNone(listed)) return Result.fail(SLACK_REACH_REFUSAL.UNREACHABLE);

  if (sharedThread !== undefined) {
    return channel?.id === sharedThread.channelId
      ? Result.succeed({ id: channel.id, name: channel.name })
      : Result.fail(SLACK_REACH_REFUSAL.NOT_IN_CHANNEL);
  }

  const inChannel =
    channel !== undefined &&
    (channel.member || (mayJoin && !channel.private && (yield* reach.bot.join(channel.id))));

  if (!inChannel)
    return Result.fail(
      reach.ownApp
        ? SLACK_REACH_REFUSAL.MANAGER_NOT_IN_CHANNEL
        : SLACK_REACH_REFUSAL.NOT_IN_CHANNEL,
    );

  if (use === SLACK_USE.READ && channel.private && !reach.ownApp) {
    return Result.fail(SLACK_REACH_REFUSAL.PRIVATE_CHANNEL);
  }

  return Result.succeed({ id: channel.id, name: channel.name });
});

export function slackMessageAuthor(
  bot: SlackWorkspaceBot,
  channel: string,
  ts: string,
): Effect.Effect<Option.Option<SlackTeammate>> {
  return Effect.gen(function* () {
    const user = Option.getOrUndefined(yield* bot.message(channel, ts))?.user;

    return user === undefined ? Option.none<SlackTeammate>() : yield* bot.userCard(user);
  }).pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning("A Slack message's author was not read", failure.message),
        Option.none<SlackTeammate>(),
      ),
    ),
  );
}
