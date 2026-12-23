import type { DatabaseServices } from "@repo/database/core/query";
import { AUTOMATION_TRIGGER, type AutomationTrigger } from "@repo/features/automation-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { Effect, Option } from "effect";
import { SlackBot, type SlackChannel, type SlackWorkspaceBot } from "./slack-bot.js";
import { SLACK_CALL_DEADLINE } from "./slack-web-api.js";

const SLACK_CHANNEL_STATUS = {
  JOINED: "joined",
  NEEDS_INVITE: "needs-invite",
  UNANSWERED: "unanswered",
} as const;

type SlackChannelStatus = (typeof SLACK_CHANNEL_STATUS)[keyof typeof SLACK_CHANNEL_STATUS];

export interface SlackChannelStanding {
  readonly channel: string;
  readonly status: SlackChannelStatus;
}

export function reachedChannels(
  bot: SlackWorkspaceBot,
): Effect.Effect<Option.Option<readonly SlackChannel[]>> {
  return bot.channels.pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning("The Slack bot could not read the team's channels", failure.message),
        Option.none(),
      ),
    ),
  );
}

export function channelNamed(
  channels: readonly SlackChannel[],
  named: string,
): SlackChannel | undefined {
  const name = named.replace(/^#/u, "").toLowerCase();

  return (
    channels.find((channel) => channel.id.toLowerCase() === name) ??
    channels.find((channel) => channel.name.toLowerCase() === name)
  );
}

const joinedStatus = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  channel: SlackChannel | undefined,
) {
  if (channel === undefined || channel.private) return SLACK_CHANNEL_STATUS.NEEDS_INVITE;
  const joined = channel.member || (yield* bot.join(channel.id));

  return joined ? SLACK_CHANNEL_STATUS.JOINED : SLACK_CHANNEL_STATUS.NEEDS_INVITE;
});

export const joinTriggerChannels = Effect.fn("web/joinTriggerChannels")(function* (
  organizationId: string,
  trigger: AutomationTrigger,
): Effect.fn.Return<
  readonly SlackChannelStanding[] | undefined,
  never,
  SlackBot | DatabaseServices
> {
  if (
    trigger.kind !== AUTOMATION_TRIGGER.INTEGRATION ||
    trigger.provider !== TRIGGER_PROVIDER.SLACK
  ) {
    return undefined;
  }

  const named = trigger.filters?.channel ?? [];

  if (named.length === 0) return undefined;
  const bot = yield* (yield* SlackBot).forWorkspace(organizationId);

  const standings = yield* Effect.gen(function* () {
    const listed = yield* reachedChannels(bot);

    if (Option.isNone(listed)) return undefined;

    return yield* Effect.forEach(named, (channel) =>
      Effect.map(joinedStatus(bot, channelNamed(listed.value, channel)), (status) => ({
        channel,
        status,
      })),
    );
  }).pipe(Effect.timeoutOption(SLACK_CALL_DEADLINE), Effect.map(Option.getOrUndefined));

  return (
    standings ?? named.map((channel) => ({ channel, status: SLACK_CHANNEL_STATUS.UNANSWERED }))
  );
});
