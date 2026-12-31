import { readChosenIdHolder } from "@repo/database/models/agent-store";
import { reactManagerChat } from "@repo/database/models/manager-chat-reactions";
import {
  slackChatMessagesAt,
  slackHeardMessagesAt,
  slackTeamWorkspaces,
} from "@repo/database/models/slack-installation-store";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { slackNameParts } from "@repo/features/slack-emoji";
import { EXCESS_KEYS, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { DateTime, Effect, Option, Predicate, Result, Schema } from "effect";
import { reactionNamed } from "../agents/reaction-emoji.js";
import { SlackBot, type SlackWorkspaceBot } from "./slack-bot.js";
import { memberIn } from "./slack-member.js";
import { slackThreadBot } from "./slack-thread-bot.js";

const SLACK_REACTION_EVENT = {
  ADDED: "reaction_added",
  REMOVED: "reaction_removed",
} as const;

const SLACK_MESSAGE_ITEM = "message";

const REACTION_DROP = {
  RETRY: "retry",
  UNKNOWN_EMOJI: "unknown_emoji",
  FROM_BOT: "from_bot",
  NOT_MESSAGE: "not_message",
  WRONG_TEAM: "wrong_team",
} as const;

type ReactionDrop = (typeof REACTION_DROP)[keyof typeof REACTION_DROP];

const ReactionEventSchema = Schema.Struct({
  type: Schema.Literal("event_callback"),
  team_id: Schema.String,
  authorizations: Schema.optionalKey(
    Schema.Array(Schema.Struct({ user_id: Schema.optionalKey(Schema.String) })),
  ),
  event: Schema.Struct({
    type: Schema.Literals(Object.values(SLACK_REACTION_EVENT)),
    user: Schema.String,
    reaction: Schema.String,
    item: Schema.Struct({
      type: Schema.String,
      channel: Schema.optionalKey(Schema.String),
      ts: Schema.optionalKey(Schema.String),
    }),
  }),
});

type ReactionEvent = typeof ReactionEventSchema.Type;

interface SlackReaction {
  readonly teamId: string;
  readonly slackUserId: string;
  readonly channel: string;
  readonly ts: string;
  readonly added: boolean;
  readonly kind: string;
  readonly emoji: string;
}

function heardLine(outcome: string): Effect.Effect<void> {
  return Effect.logInfo("A Slack reaction was heard", { outcome });
}

function reactionOf(callback: ReactionEvent, retried: boolean): SlackReaction | ReactionDrop {
  const { event } = callback;

  if (retried) return REACTION_DROP.RETRY;
  const botUserId = callback.authorizations?.[0]?.user_id;

  if (botUserId === undefined || event.user === botUserId) return REACTION_DROP.FROM_BOT;
  const { channel, ts } = event.item;

  if (event.item.type !== SLACK_MESSAGE_ITEM || channel === undefined || ts === undefined) {
    return REACTION_DROP.NOT_MESSAGE;
  }

  const { base } = slackNameParts(event.reaction);
  const named = reactionNamed(event.reaction) ?? reactionNamed(base);

  if (named === undefined) return REACTION_DROP.UNKNOWN_EMOJI;
  const added = event.type === SLACK_REACTION_EVENT.ADDED;

  return {
    teamId: callback.team_id,
    slackUserId: event.user,
    channel,
    ts,
    added,
    kind: named.name,
    emoji: named.emoji,
  };
}

const chatMessagesAt = Effect.fnUntraced(function* (
  organizationId: string,
  channel: string,
  ts: string,
) {
  const [posted, heard] = yield* Effect.all(
    [
      slackChatMessagesAt(organizationId, channel, ts),
      slackHeardMessagesAt(organizationId, channel, ts),
    ],
    { concurrency: "unbounded" },
  );

  const chatIds = new Map<string, Set<string>>();

  for (const { agentId, chatId } of [...posted, ...heard]) {
    if (chatId === null) continue;
    chatIds.set(agentId, (chatIds.get(agentId) ?? new Set()).add(chatId));
  }

  return chatIds;
});

const mirrorToManagerChat = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  organizationId: string,
  reacted: SlackReaction,
  agentId: string,
  chatIds: ReadonlySet<string>,
) {
  const email = bot.userEmail(reacted.slackUserId);
  const member = yield* memberIn(bot, email, organizationId, reacted);

  if (Option.isNone(member)) return;
  const userId = member.value;
  const now = yield* DateTime.nowAsDate;

  for (const chatId of chatIds) {
    yield* reactManagerChat(userId, {
      agentId,
      messageId: chatId,
      by: MANAGER_CHAT_AUTHOR.PERSON,
      kind: reacted.kind,
      emoji: reacted.emoji,
      reacted: reacted.added,
      now,
    });
  }
});

const handManagerAppReaction = Effect.fnUntraced(function* (
  reacted: SlackReaction,
  managerId: string,
) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;
  const manager = yield* readChosenIdHolder(managerId);

  if (Option.isNone(manager)) return;

  const { bot, sharedThread } = yield* slackThreadBot(slack, manager.value, {
    channelId: reacted.channel,
    ts: reacted.ts,
  });

  if (!bot.connected || Option.isSome(sharedThread)) return;

  const { organizationId } = manager.value;
  const messages = yield* chatMessagesAt(organizationId, reacted.channel, reacted.ts);
  const chatIds = messages.get(managerId);

  if (chatIds === undefined) return;
  yield* mirrorToManagerChat(bot, organizationId, reacted, managerId, chatIds);
});

const handSharedBotReaction = Effect.fnUntraced(function* (reacted: SlackReaction) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;

  for (const organizationId of yield* slackTeamWorkspaces(reacted.teamId)) {
    const messages = yield* chatMessagesAt(organizationId, reacted.channel, reacted.ts);

    for (const [agentId, chatIds] of messages) {
      const manager = yield* readChosenIdHolder(agentId);

      if (Option.isNone(manager)) continue;

      const { bot, sharedThread } = yield* slackThreadBot(slack, manager.value, {
        channelId: reacted.channel,
        ts: reacted.ts,
      });

      if (!bot.connected || Option.isNone(sharedThread)) continue;
      yield* mirrorToManagerChat(bot, organizationId, reacted, agentId, chatIds);
    }
  }
});

export function slackReactionInbound(payload: UnparsedWireValue, retried: boolean) {
  const callback = readEither(ReactionEventSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(callback)) return undefined;
  const reacted = reactionOf(callback.success, retried);

  if (Predicate.isString(reacted)) return { heard: heardLine(reacted), work: undefined };

  return { heard: heardLine("acted"), work: handSharedBotReaction(reacted) };
}

export function slackManagerReactionInbound(
  payload: UnparsedWireValue,
  retried: boolean,
  managerId: string,
  managerTeam?: string,
) {
  const callback = readEither(ReactionEventSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(callback)) return undefined;
  const reacted = reactionOf(callback.success, retried);

  if (Predicate.isString(reacted)) return { heard: heardLine(reacted), work: undefined };

  if (managerTeam !== undefined && reacted.teamId !== managerTeam) {
    return { heard: heardLine(REACTION_DROP.WRONG_TEAM), work: undefined };
  }

  return { heard: heardLine("acted"), work: handManagerAppReaction(reacted, managerId) };
}
