import { readChosenIdHolder } from "@repo/database/models/agent-store";
import { reactManagerChat } from "@repo/database/models/manager-chat-reactions";
import {
  slackChatMessagesAt,
  slackHeardMessagesAt,
} from "@repo/database/models/slack-installation-store";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { slackNameParts } from "@repo/features/slack-emoji";
import { EXCESS_KEYS, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { DateTime, Effect, Option, Predicate, Result, Schema } from "effect";
import { reactionNamed } from "../agents/reaction-emoji.js";
import { SlackBot, type SlackWorkspaceBot } from "./slack-bot.js";
import { memberIn } from "./slack-member.js";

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
  SHARED_BOT: "shared_bot",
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

const chatIdsAt = Effect.fnUntraced(function* (
  organizationId: string,
  channel: string,
  ts: string,
  managerId: string,
) {
  const [posted, heard] = yield* Effect.all(
    [
      slackChatMessagesAt(organizationId, channel, ts),
      slackHeardMessagesAt(organizationId, channel, ts),
    ],
    { concurrency: "unbounded" },
  );

  return new Set(
    [...posted, ...heard].flatMap(({ agentId, chatId }) =>
      agentId === managerId && chatId !== null ? [chatId] : [],
    ),
  );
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
  const bot = yield* slack.forAgent(manager.value);

  if (!bot.connected) return;

  const { organizationId } = manager.value;
  const chatIds = yield* chatIdsAt(organizationId, reacted.channel, reacted.ts, managerId);

  if (chatIds.size === 0) return;
  yield* mirrorToManagerChat(bot, organizationId, reacted, managerId, chatIds);
});

export function slackReactionInbound(payload: UnparsedWireValue, retried: boolean) {
  const callback = readEither(ReactionEventSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(callback)) return undefined;
  const reacted = reactionOf(callback.success, retried);

  return {
    heard: heardLine(Predicate.isString(reacted) ? reacted : REACTION_DROP.SHARED_BOT),
    work: undefined,
  };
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
