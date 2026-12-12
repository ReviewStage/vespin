import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  currentSlackThread,
  type SlackStoredThread,
} from "@repo/database/models/slack-installation-store";
import { SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { Effect, Option, Result } from "effect";
import { type SlackAgentBot, SlackBot, type SlackChannel, sharedBotFor } from "./slack-bot.js";

export const SLACK_REACH_REFUSAL = {
  NOT_CONNECTED:
    "Refused: your workspace has not connected the Slack bot; an owner or admin connects it under Settings.",
  UNREACHABLE: "Refused: Slack did not answer; try again in a minute.",
  NOT_IN_CHANNEL: `Refused: the Slack bot is not in that channel. ${AGENT_TOOL.LIST_SLACK_CHANNELS} lists where it is; ask a person to add the bot to the channel.`,
  MANAGER_NOT_IN_CHANNEL:
    "Refused: Slack answered not_in_channel: invite the Manager's bot to the channel.",
} as const;

export type SlackReachRefusal = (typeof SLACK_REACH_REFUSAL)[keyof typeof SLACK_REACH_REFUSAL];

export interface SlackReach {
  readonly bot: SlackAgentBot;
  readonly agent: Agent;
  readonly botUserId: string | undefined;
  readonly thread: Option.Option<SlackStoredThread>;
}

export interface ReachedChannel {
  readonly id: string;
  readonly name?: string;
}

export const SLACK_USE = { POST: "post", READ: "read" } as const;

type SlackUse = (typeof SLACK_USE)[keyof typeof SLACK_USE];

function channelNamed(channels: readonly SlackChannel[], named: string): SlackChannel | undefined {
  const name = named.replace(/^#/u, "");

  return channels.find((channel) => channel.id === named || channel.name === name);
}

export const reachSlack = Effect.fn("web/reachSlack")(function* (
  agent: Agent,
  target?: { readonly channel?: string | undefined },
): Effect.fn.Return<
  Result.Result<SlackReach, SlackReachRefusal>,
  StoreFailure,
  SlackBot | DatabaseServices
> {
  const slack = yield* SlackBot;
  const thread = yield* currentSlackThread(agent.id);

  const useSharedBot =
    target !== undefined &&
    Option.isSome(thread) &&
    thread.value.origin === SLACK_THREAD_ORIGIN.START &&
    (target.channel === undefined || target.channel === thread.value.channelId);

  const bot = useSharedBot
    ? yield* sharedBotFor(slack.forWorkspace, agent)
    : yield* slack.forAgent(agent);

  if (!bot.connected) return Result.fail(SLACK_REACH_REFUSAL.NOT_CONNECTED);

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

  return Result.succeed({ bot, agent, botUserId: team.value.botUserId, thread });
});

export const reachChannel = Effect.fn("web/reachSlackChannel")(function* (
  reach: SlackReach,
  named: string,
  use: SlackUse,
  threadTs?: string,
): Effect.fn.Return<Result.Result<ReachedChannel, SlackReachRefusal>, never, DatabaseServices> {
  const current = Option.getOrUndefined(reach.thread);

  const inCurrent =
    current !== undefined &&
    current.channelId === named &&
    (use === SLACK_USE.POST || threadTs === current.threadTs);

  if (inCurrent) return Result.succeed({ id: named });
  const listed = yield* reach.bot.channels;

  if (Option.isNone(listed)) return Result.fail(SLACK_REACH_REFUSAL.UNREACHABLE);
  const channel = channelNamed(listed.value, named);

  if (channel === undefined || !channel.member)
    return Result.fail(
      reach.bot.managerApp
        ? SLACK_REACH_REFUSAL.MANAGER_NOT_IN_CHANNEL
        : SLACK_REACH_REFUSAL.NOT_IN_CHANNEL,
    );

  return Result.succeed({ id: channel.id, name: channel.name });
});
