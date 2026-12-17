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
import { memberIn } from "./slack-agent-starts.js";
import { SlackBot, type SlackWorkspaceBot } from "./slack-bot.js";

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

const SKIN_TONE_MARK = "::";

const QUOTE_CHARS = 200;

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

interface MirroredChatTarget {
  readonly agentId: string;
  readonly chatId: string;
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

  const base = event.reaction.split(SKIN_TONE_MARK)[0] ?? "";
  const named = reactionNamed(base);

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

function uniqueTargets(targets: readonly MirroredChatTarget[]): readonly MirroredChatTarget[] {
  const seen = new Map<string, Set<string>>();
  const kept: MirroredChatTarget[] = [];

  for (const target of targets) {
    const chats = seen.get(target.agentId) ?? new Set<string>();

    if (chats.has(target.chatId)) continue;
    chats.add(target.chatId);
    seen.set(target.agentId, chats);
    kept.push(target);
  }

  return kept;
}

const chatTargetsAt = Effect.fnUntraced(function* (
  organizationId: string,
  channel: string,
  ts: string,
  managerApp: boolean,
  managerId?: string,
) {
  const [posted, heard] = yield* Effect.all(
    [
      slackChatMessagesAt(organizationId, channel, ts),
      slackHeardMessagesAt(organizationId, channel, ts),
    ],
    { concurrency: "unbounded" },
  );

  const fromPosted = posted.flatMap((row) =>
    row.managerApp === managerApp && (managerId === undefined || row.agentId === managerId)
      ? [{ agentId: row.agentId, chatId: row.chatId }]
      : [],
  );

  const fromHeard = heard.flatMap((row) =>
    row.chatId !== null &&
    row.managerApp === managerApp &&
    (managerId === undefined || row.agentId === managerId)
      ? [{ agentId: row.agentId, chatId: row.chatId }]
      : [],
  );

  return uniqueTargets([...fromPosted, ...fromHeard]);
});

const mirrorToManagerChat = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  organizationId: string,
  reacted: SlackReaction,
  targets: readonly MirroredChatTarget[],
) {
  if (!bot.connected || targets.length === 0) return;
  const email = bot.userEmail(reacted.slackUserId);
  const member = yield* memberIn(bot, email, organizationId, reacted);

  if (Option.isNone(member)) return;
  const userId = member.value;
  const now = yield* DateTime.nowAsDate;

  for (const { agentId, chatId } of targets) {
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

    const permalink = yield* bot.permalink(reacted.channel, reacted.ts).pipe(
      Effect.catchTag("SlackBotFailure", (failure) =>
        Effect.as(
          Effect.logWarning("A reacted Slack message's link was not read", {
            failure: failure.message,
          }),
          Option.none<string>(),
        ),
      ),
    );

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

const handWorkspaceReaction = Effect.fnUntraced(function* (reacted: SlackReaction) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;

  const bots = yield* Effect.forEach(yield* slackTeamWorkspaces(reacted.teamId), (organizationId) =>
    Effect.map(slack.forWorkspace(organizationId), (bot) => ({ organizationId, bot })),
  );

  let mirrored = false;

  for (const { organizationId, bot } of bots) {
    const targets = yield* chatTargetsAt(organizationId, reacted.channel, reacted.ts, false);

    if (targets.length === 0) continue;
    mirrored = true;
    yield* mirrorToManagerChat(bot, organizationId, reacted, targets);
  }

  if (mirrored) return;

  if (reacted.feedback !== undefined && reacted.itemUser === reacted.botUserId) {
    yield* handFeedback(reacted, reacted.feedback, bots);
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

  if (!bot.connected || !bot.managerApp) return;

  const targets = yield* chatTargetsAt(
    manager.value.organizationId,
    reacted.channel,
    reacted.ts,
    true,
    managerId,
  );

  if (targets.length === 0) return;
  yield* mirrorToManagerChat(bot, manager.value.organizationId, reacted, targets);
});

export function slackReactionInbound(payload: UnparsedWireValue, retried: boolean) {
  const callback = readEither(ReactionEventSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(callback)) return undefined;
  const reacted = reactionOf(callback.success, retried);

  if (Predicate.isString(reacted)) return { heard: heardLine(reacted), work: undefined };

  return { heard: heardLine("acted"), work: handWorkspaceReaction(reacted) };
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
