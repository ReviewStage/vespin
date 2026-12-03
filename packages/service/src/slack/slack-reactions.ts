import { readVisibleAgent } from "@repo/database/models/agent-store";
import {
  slackAgentThreadAt,
  slackTeamWorkspaces,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { causeKind } from "@repo/runtime/effect";
import {
  EXCESS_KEYS,
  MESSAGE_CHANNEL,
  SLACK_LINE_BOUNDS,
  type UnparsedWireValue,
} from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Option, Predicate, Result, Schema } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { afterResponse } from "../http/after-response.js";
import { memberIn } from "./slack-agent-starts.js";
import { SlackBot } from "./slack-bot.js";

const SLACK_REACTION_ADDED = "reaction_added";

const SLACK_MESSAGE_ITEM = "message";

const FEEDBACK = { UP: "👍", DOWN: "👎" } as const;

type Feedback = (typeof FEEDBACK)[keyof typeof FEEDBACK];

const FEEDBACK_OF_REACTION: ReadonlyMap<string, Feedback> = new Map([
  ["+1", FEEDBACK.UP],
  ["thumbsup", FEEDBACK.UP],
  ["-1", FEEDBACK.DOWN],
  ["thumbsdown", FEEDBACK.DOWN],
]);

const SKIN_TONE_MARK = "::";

const QUOTE_CHARS = 200;

const REACTION_DROP = {
  RETRY: "retry",
  NOT_FEEDBACK: "not_feedback",
  FROM_BOT: "from_bot",
  NOT_BOT_MESSAGE: "not_bot_message",
} as const;

type ReactionDrop = (typeof REACTION_DROP)[keyof typeof REACTION_DROP];

const ReactionAddedSchema = Schema.Struct({
  type: Schema.Literal("event_callback"),
  team_id: Schema.String,
  event_id: Schema.String,
  authorizations: Schema.optionalKey(
    Schema.Array(Schema.Struct({ user_id: Schema.optionalKey(Schema.String) })),
  ),
  event: Schema.Struct({
    type: Schema.Literal(SLACK_REACTION_ADDED),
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

type ReactionAdded = typeof ReactionAddedSchema.Type;

interface SlackFeedback {
  readonly teamId: string;
  readonly eventId: string;
  readonly slackUserId: string;
  readonly channel: string;
  readonly ts: string;
  readonly feedback: Feedback;
}

function heardLine(outcome: string): Effect.Effect<void> {
  return Effect.logInfo("A Slack reaction was heard", { outcome });
}

function feedbackOf(added: ReactionAdded, retried: boolean): SlackFeedback | ReactionDrop {
  const { event } = added;

  if (retried) return REACTION_DROP.RETRY;
  const feedback = FEEDBACK_OF_REACTION.get(event.reaction.split(SKIN_TONE_MARK)[0] ?? "");

  if (feedback === undefined) return REACTION_DROP.NOT_FEEDBACK;
  const botUserId = added.authorizations?.[0]?.user_id;

  if (botUserId === undefined || event.user === botUserId) return REACTION_DROP.FROM_BOT;
  const { channel, ts } = event.item;

  if (
    event.item.type !== SLACK_MESSAGE_ITEM ||
    channel === undefined ||
    ts === undefined ||
    event.item_user !== botUserId
  ) {
    return REACTION_DROP.NOT_BOT_MESSAGE;
  }

  return {
    teamId: added.team_id,
    eventId: added.event_id,
    slackUserId: event.user,
    channel,
    ts,
    feedback,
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

const handFeedback = Effect.fnUntraced(function* (reacted: SlackFeedback) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;

  const bots = yield* Effect.forEach(yield* slackTeamWorkspaces(reacted.teamId), (organizationId) =>
    Effect.map(slack.forWorkspace(organizationId), (bot) => ({ organizationId, bot })),
  );

  const reading = bots.find(({ bot }) => bot.connected)?.bot;

  if (reading === undefined) return;
  const message = yield* reading.message(reacted.channel, reacted.ts);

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

    if (Option.isNone(agent) || agent.value.archivedAt !== null) return;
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
        text: feedbackPrompt(reacted.feedback, quote, permalink),
        serverWords: "",
        clientKey: reacted.eventId,
        sender: { kind: MESSAGE_SENDER.MEMBER, userId },
        metadata: {
          channel: MESSAGE_CHANNEL.SLACK,
          words: `${reacted.feedback} on "${quote}"`,
          ...(url === undefined ? undefined : { url }),
        },
      },
    );

    return;
  }
});

export function actOnSlackReaction(payload: UnparsedWireValue, retried: boolean) {
  const added = readEither(ReactionAddedSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(added)) return undefined;
  const reacted = feedbackOf(added.success, retried);

  if (Predicate.isString(reacted)) return heardLine(reacted);

  return Effect.andThen(
    heardLine("acted"),
    afterResponse(
      "a Slack reaction",
      handFeedback(reacted).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("a Slack reaction was not handed to the agent", {
            failure: causeKind(cause),
          }),
        ),
      ),
    ),
  );
}
