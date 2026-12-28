import { readChosenIdHolder, readVisibleAgent } from "@repo/database/models/agent-store";
import { reactManagerChat } from "@repo/database/models/manager-chat-reactions";
import {
  slackAgentThreadAt,
  slackChatMessagesAt,
  slackHeardMessagesAt,
  slackTeamWorkspaces,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { slackNameParts } from "@repo/features/slack-emoji";
import {
  EXCESS_KEYS,
  MESSAGE_CHANNEL,
  SLACK_LINE_BOUNDS,
  type UnparsedWireValue,
} from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { DateTime, Effect, Option, Predicate, Result, Schema } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { reactionNamed } from "../agents/reaction-emoji.js";
import { SlackBot, type SlackWorkspaceBot } from "./slack-bot.js";
import { memberIn } from "./slack-member.js";

const SLACK_REACTION_EVENT = {
  ADDED: "reaction_added",
  REMOVED: "reaction_removed",
} as const;

const SLACK_MESSAGE_ITEM = "message";

const FEEDBACK = { UP: "👍", DOWN: "👎" } as const;

type Feedback = (typeof FEEDBACK)[keyof typeof FEEDBACK];

const FEEDBACK_OF_REACTION: ReadonlyMap<string, Feedback> = new Map([
  ["+1", FEEDBACK.UP],
  ["thumbsup", FEEDBACK.UP],
  ["-1", FEEDBACK.DOWN],
  ["thumbsdown", FEEDBACK.DOWN],
]);

const QUOTE_CHARS = 200;

const REACTION_DROP = {
  RETRY: "retry",
  UNKNOWN_EMOJI: "unknown_emoji",
  FROM_BOT: "from_bot",
  NOT_MESSAGE: "not_message",
  WRONG_TEAM: "wrong_team",
  NOT_FEEDBACK: "not_feedback",
} as const;

type ReactionDrop = (typeof REACTION_DROP)[keyof typeof REACTION_DROP];

const ReactionEventSchema = Schema.Struct({
  type: Schema.Literal("event_callback"),
  team_id: Schema.String,
  event_id: Schema.String,
  authorizations: Schema.optionalKey(
    Schema.Array(Schema.Struct({ user_id: Schema.optionalKey(Schema.String) })),
  ),
  event: Schema.Struct({
    type: Schema.Literals(Object.values(SLACK_REACTION_EVENT)),
    user: Schema.String,
    reaction: Schema.String,
    item_user: Schema.optionalKey(Schema.String),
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
  readonly eventId: string;
  readonly slackUserId: string;
  readonly botUserId: string;
  readonly itemUser: string | undefined;
  readonly channel: string;
  readonly ts: string;
  readonly added: boolean;
  readonly kind: string;
  readonly emoji: string;
  readonly feedback: Feedback | undefined;
}

interface WorkspaceBot {
  readonly organizationId: string;
  readonly bot: SlackWorkspaceBot;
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
    eventId: callback.event_id,
    slackUserId: event.user,
    botUserId,
    itemUser: event.item_user,
    channel,
    ts,
    added,
    kind: named.name,
    emoji: named.emoji,
    feedback: added ? FEEDBACK_OF_REACTION.get(base) : undefined,
  };
}

function quoteOf(text: string): string {
  const line = text.replace(/\s+/gu, " ").trim();

  return line.length <= QUOTE_CHARS ? line : `${line.slice(0, QUOTE_CHARS)}…`;
}

function feedbackPrompt(
  feedback: Feedback,
  quote: string,
  permalink: Option.Option<string>,
): string {
  const where = Option.match(permalink, {
    onNone: () => "in the Slack thread",
    onSome: (link) => `in the Slack thread (${link})`,
  });

  return [
    `${feedback} on your message: "${quote}"`,
    "---",
    `A member reacted ${feedback} to that message, which you sent ${where}. Take it as their feedback on it; it asks no reply in Slack.`,
  ].join("\n\n");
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

const handFeedback = Effect.fnUntraced(function* (
  reacted: SlackReaction,
  feedback: Feedback,
  bots: readonly WorkspaceBot[],
) {
  const reading = bots.find(({ bot }) => bot.connected)?.bot;

  if (reading === undefined) return;

  const message = yield* reading.message(reacted.channel, reacted.ts).pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning("A reacted Slack message was not read, so no feedback is handed on", {
          failure: failure.message,
        }),
        Option.none(),
      ),
    ),
  );

  if (Option.isNone(message) || !message.value.bot) return;

  for (const { organizationId, bot } of bots) {
    const kept = yield* slackAgentThreadAt(organizationId, reacted.channel, message.value.threadTs);

    if (Option.isNone(kept)) continue;

    if (!bot.connected) return;
    const email = bot.userEmail(reacted.slackUserId);
    const member = yield* memberIn(bot, email, organizationId, reacted);

    if (Option.isNone(member)) return;
    const userId = member.value;
    const agent = yield* readVisibleAgent(userId, kept.value.agentId);

    if (
      Option.isNone(agent) ||
      agent.value.archivedAt !== null ||
      agent.value.kind === AGENT_KIND.MANAGER
    ) {
      return;
    }

    const permalink = yield* bot.permalink(reacted.channel, reacted.ts);
    const quote = quoteOf(message.value.text);

    const url = Option.getOrUndefined(
      Option.filter(permalink, (link) => link.length <= SLACK_LINE_BOUNDS.URL_CHARS),
    );

    yield* steerAgent(
      yield* routedSessions(userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      userId,
      agent.value,
      {
        text: feedbackPrompt(feedback, quote, permalink),
        serverWords: "",
        clientKey: reacted.eventId,
        sender: { kind: MESSAGE_SENDER.MEMBER, userId },
        metadata: {
          channel: MESSAGE_CHANNEL.SLACK,
          words: `${feedback} on "${quote}"`,
          ...(url === undefined ? undefined : { url }),
        },
      },
    );

    return;
  }
});

const handWorkspaceReaction = Effect.fnUntraced(function* (
  reacted: SlackReaction,
  feedback: Feedback,
) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;

  const bots = yield* Effect.forEach(yield* slackTeamWorkspaces(reacted.teamId), (organizationId) =>
    Effect.map(slack.forWorkspace(organizationId), (bot) => ({ organizationId, bot })),
  );

  yield* handFeedback(reacted, feedback, bots);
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

  if (Predicate.isString(reacted)) return { heard: heardLine(reacted), work: undefined };

  if (reacted.feedback === undefined || reacted.itemUser !== reacted.botUserId) {
    return { heard: heardLine(REACTION_DROP.NOT_FEEDBACK), work: undefined };
  }

  return { heard: heardLine("acted"), work: handWorkspaceReaction(reacted, reacted.feedback) };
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
