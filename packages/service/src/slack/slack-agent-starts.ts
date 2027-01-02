import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readChosenIdHolder } from "@repo/database/models/agent-store";
import { chiefOfStaffOf } from "@repo/database/models/chief-of-staff";
import {
  claimSlackThreadTurn,
  currentSlackThread,
  recordSlackAgentThread,
  type SlackThread,
  slackAgentThreadAt,
  slackMessagePostedAs,
  slackTeamWorkspaces,
  slackThreadOfLine,
} from "@repo/database/models/slack-installation-store";
import { readAccountName } from "@repo/database/models/workspace-store";
import { type SettledAgentTurn, turnOpeningLine } from "@repo/database/models/writer";
import { SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import { LIMIT_REACHED_WORDS } from "@repo/features/agent-failure-words";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { causeKind } from "@repo/runtime/effect";
import { EXCESS_KEYS, MESSAGE_CHANNEL, TURN_STATUS, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Exit, Option, Predicate, Result } from "effect";
import { listMembers } from "../accounts/workspace-members.js";
import { agentLink } from "../agents/written-mentions.js";
import { TURN_FAILURE } from "../core.js";
import {
  addressedOf,
  editedOf,
  heardKind,
  SLACK_DROP,
  SLACK_HEARD,
  type SlackAddressed,
  threadOf,
} from "./slack-addressed.js";
import { earlierInThread, sendToAgent } from "./slack-agent-sends.js";
import {
  SlackBot,
  type SlackMessageContent,
  type SlackTeammate,
  type SlackWorkspaceBot,
} from "./slack-bot.js";
import { type EventCallback, EventCallbackSchema } from "./slack-event-callback.js";
import { actOnSlackEdit, type SlackEditScope } from "./slack-heard-edits.js";
import { slackManagerTitle } from "./slack-manager-app-manifest.js";
import { slackOpenInBlock } from "./slack-markdown.js";
import { agentHears, HEARING, type Hearing, memberIn, memberOpensAgent } from "./slack-member.js";
import { slackThreadBot } from "./slack-thread-bot.js";
import { plainReply, told } from "./slack-thread-replies.js";
import { slackPostFiring } from "./slack-trigger.js";

const SLACK_MESSAGE_CHANGED = "message_changed";

const SLACK_ROUTE = { SHARED_BOT: "shared_bot", OWN_APP: "own_app" } as const;

type SlackRoute = (typeof SLACK_ROUTE)[keyof typeof SLACK_ROUTE];

export const SLACK_REPLY = {
  NO_MEMBER: `I couldn't find you in a ${PRODUCT_NAME} workspace connected to this Slack. Connect your Slack account in ${PRODUCT_NAME}'s Settings › Integrations, then write to me again.`,
  NO_CHIEF_OF_STAFF: `Open ${PRODUCT_NAME} to finish setting up, then write to me again.`,
  UNREAD_TEAMMATE: `I couldn't reach Slack to check who you are, so I didn't act on that. Please write to me again in a minute.`,
  NOT_TEAMMATE: `I only take work from full members of this Slack workspace, so I didn't act on that.`,
} as const;

function heardLine(kind: string, outcome: string): Effect.Effect<void> {
  return Effect.logInfo("A Slack event was heard", { event: kind, outcome });
}

function postedFromVespin(organizationId: string, addressed: SlackAddressed) {
  if (addressed.threadTs === undefined) return Effect.succeed(false);

  return slackMessagePostedAs(
    organizationId,
    addressed.slackUserId,
    addressed.channel,
    addressed.ts,
  );
}

const heldByManager = (agentId: string) =>
  Effect.map(
    readChosenIdHolder(agentId),
    Option.exists((agent) => agent.kind === AGENT_KIND.MANAGER),
  );

const sendToChiefOfStaff = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  addressed: SlackAddressed,
  organizationId: string,
  userId: string,
) {
  const { channel, threadTs } = addressed;
  const thread = threadOf(addressed);
  const chiefOfStaff = yield* chiefOfStaffOf({ userId, workspaceId: organizationId });

  if (Option.isNone(chiefOfStaff)) {
    yield* told(bot, channel, thread, plainReply(SLACK_REPLY.NO_CHIEF_OF_STAFF));

    return;
  }

  const agentId = chiefOfStaff.value;

  const earlier =
    threadTs === undefined
      ? []
      : earlierInThread(yield* bot.threadMessages(channel, thread), addressed);

  yield* recordSlackAgentThread({
    organizationId,
    channelId: channel,
    threadTs: thread,
    agentId,
    userId,
    origin: SLACK_THREAD_ORIGIN.START,
  });
  yield* sendToAgent(bot, addressed, organizationId, userId, agentId, earlier);
});

const actOnAddressed = Effect.fnUntraced(function* (addressed: SlackAddressed) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;
  const thread = threadOf(addressed);

  const bots = yield* Effect.forEach(
    yield* slackTeamWorkspaces(addressed.teamId),
    (organizationId) =>
      Effect.map(slack.forWorkspace(organizationId), (bot) => ({ organizationId, bot })),
  );

  const answering = bots.find(({ bot }) => bot.connected)?.bot;

  if (answering === undefined) {
    yield* Effect.logWarning(
      "a Slack message came from a team no workspace holds the bot's token for",
    );

    return;
  }

  const email = yield* Effect.cached(answering.userEmail(addressed.slackUserId));

  if (addressed.threadTs !== undefined) {
    for (const { organizationId, bot } of bots) {
      const kept = yield* slackAgentThreadAt(organizationId, addressed.channel, thread);

      if (Option.isNone(kept)) continue;

      if (!bot.connected) return;

      if (yield* heldByManager(kept.value.agentId)) {
        if (kept.value.origin === SLACK_THREAD_ORIGIN.START) {
          yield* actOnManagerAddressed(addressed, kept.value.agentId, SLACK_ROUTE.SHARED_BOT);
        }

        return;
      }

      if (!(yield* agentHears(kept.value.agentId, addressed))) return;
      const member = yield* memberIn(bot, email, organizationId, addressed);

      if (Option.isNone(member)) {
        if (!addressed.overheard) {
          yield* told(bot, addressed.channel, thread, plainReply(SLACK_REPLY.NO_MEMBER));
        }

        return;
      }

      yield* sendToAgent(bot, addressed, organizationId, member.value, kept.value.agentId);

      return;
    }
  }

  if (addressed.overheard) return;

  for (const { organizationId, bot } of bots) {
    if (!bot.connected) continue;
    const member = yield* memberIn(bot, email, organizationId, addressed);

    if (Option.isNone(member)) continue;
    yield* sendToChiefOfStaff(bot, addressed, organizationId, member.value);

    return;
  }

  yield* told(answering, addressed.channel, thread, plainReply(SLACK_REPLY.NO_MEMBER));
});

const notSharedWords = Effect.fnUntraced(function* (manager: Agent) {
  const members = yield* listMembers(manager.organizationId);
  const refused = `${slackManagerTitle(manager, members)} isn't shared with you.`;
  const owner = members.find(({ userId }) => userId === manager.userId)?.name.trim() ?? "";

  return isChiefOfStaff(manager) || owner === ""
    ? refused
    : `${refused} Ask ${owner} to share it in ${PRODUCT_NAME}.`;
});

const REFUSED_WORDS = {
  [HEARING.NOT_SHARED]: notSharedWords,
  [HEARING.NO_MEMBER]: () => Effect.succeed(SLACK_REPLY.NO_MEMBER),
  [HEARING.UNREAD]: () => Effect.succeed(SLACK_REPLY.UNREAD_TEAMMATE),
};

const refuseManagerDirect = Effect.fnUntraced(function* (
  addressed: SlackAddressed,
  managerId: string,
  why: keyof typeof REFUSED_WORDS,
) {
  const manager = yield* readChosenIdHolder(managerId);

  if (Option.isNone(manager)) return;

  const { bot } = yield* slackThreadBot(yield* SlackBot, manager.value, {
    channelId: addressed.channel,
    ts: threadOf(addressed),
  });

  if (!bot.connected) return;
  const words = yield* REFUSED_WORDS[why](manager.value);
  yield* told(bot, addressed.channel, threadOf(addressed), plainReply(words));
});

const speakingIn = Effect.fnUntraced(function* (manager: Agent, memberId: string) {
  if (yield* memberOpensAgent(memberId, manager.id)) {
    return { userId: memberId, colleague: undefined };
  }

  const name = (yield* readAccountName(memberId)) ?? "A colleague";

  return { userId: manager.userId, colleague: { name, colleagueId: memberId } };
});

const actOnManagerAddressed = Effect.fnUntraced(function* (
  addressed: SlackAddressed,
  managerId: string,
  route: SlackRoute,
) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;
  const manager = yield* readChosenIdHolder(managerId);

  if (Option.isNone(manager)) return;
  const { organizationId } = manager.value;
  const thread = threadOf(addressed);

  if (yield* postedFromVespin(organizationId, addressed)) return;

  if (addressed.overheard) {
    const kept = yield* slackAgentThreadAt(organizationId, addressed.channel, thread);

    if (!Option.exists(kept, (held) => held.agentId === managerId)) return;
  }

  const { bot, sharedThread } = yield* slackThreadBot(slack, manager.value, {
    channelId: addressed.channel,
    ts: thread,
  });

  const throughSharedBot = route === SLACK_ROUTE.SHARED_BOT;

  if (!bot.connected || Option.isSome(sharedThread) !== throughSharedBot) return;
  const email = bot.userEmail(addressed.slackUserId);
  const member = yield* memberIn(bot, email, organizationId, addressed);

  if (throughSharedBot) {
    if (Option.isSome(member)) {
      const { userId, colleague } = yield* speakingIn(manager.value, member.value);
      yield* sendToAgent(bot, addressed, organizationId, userId, managerId, [], colleague);
    } else if (!addressed.overheard) {
      yield* told(bot, addressed.channel, thread, plainReply(SLACK_REPLY.NO_MEMBER));
    }

    return;
  }

  const read = Option.isSome(member)
    ? Result.succeed(Option.none<SlackTeammate>())
    : yield* Effect.result(bot.teammate(addressed.slackUserId, addressed.teamId));

  if (Result.isFailure(read)) {
    yield* Effect.logWarning("a Slack teammate could not be read", read.failure.message);

    if (!addressed.overheard) {
      yield* told(bot, addressed.channel, thread, plainReply(SLACK_REPLY.UNREAD_TEAMMATE));
    }

    return;
  }

  const teammate = read.success;

  if (Option.isNone(member) && Option.isNone(teammate)) {
    if (!addressed.overheard) {
      yield* told(bot, addressed.channel, thread, plainReply(SLACK_REPLY.NOT_TEAMMATE));
    }

    return;
  }

  const userId = Option.getOrElse(member, () => manager.value.userId);
  const heard = yield* slackAgentThreadAt(organizationId, addressed.channel, thread);

  const earlier =
    addressed.threadTs === undefined || Option.exists(heard, (held) => held.agentId === managerId)
      ? []
      : earlierInThread(yield* bot.threadMessages(addressed.channel, thread), addressed);

  yield* recordSlackAgentThread({
    organizationId,
    channelId: addressed.channel,
    threadTs: thread,
    agentId: managerId,
    userId,
    origin: SLACK_THREAD_ORIGIN.MANAGER_APP,
  });
  yield* sendToAgent(
    bot,
    addressed,
    organizationId,
    userId,
    managerId,
    earlier,
    Option.getOrUndefined(teammate),
  );
});

function alongsideFired<A, E, R, A2, E2, R2>(
  acted: Effect.Effect<A, E, R>,
  fired: Effect.Effect<A2, E2, R2> | undefined,
): Effect.Effect<A | A2, E | E2, R | R2> {
  if (fired === undefined) return acted;

  return Effect.flatMap(Effect.exit(acted), (actedExit) =>
    Effect.flatMap(
      Effect.exit(fired),
      (firedExit): Effect.Effect<A2, E | E2> =>
        Exit.isFailure(actedExit) ? Effect.failCause(actedExit.cause) : firedExit,
    ),
  );
}

function editInbound<A = never, E = never, R = never>(
  callback: EventCallback,
  scope: SlackEditScope,
  fired: Effect.Effect<A, E, R> | undefined,
) {
  const kind = heardKind(callback.event);
  const edited = editedOf(callback);

  if (Predicate.isString(edited)) return { heard: heardLine(kind, edited), work: fired };

  return {
    heard: heardLine(kind, "edited"),
    work: alongsideFired(actOnSlackEdit(edited, scope), fired),
  };
}

export function slackManagerInbound(
  payload: UnparsedWireValue,
  retried: boolean,
  managerId: string,
) {
  const callback = readEither(EventCallbackSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(callback)) {
    return { heard: heardLine(SLACK_HEARD.OTHER, SLACK_DROP.UNREAD), work: undefined };
  }

  const kind = heardKind(callback.success.event);

  if (retried) return { heard: heardLine(kind, SLACK_DROP.RETRY), work: undefined };

  if (callback.success.event.subtype === SLACK_MESSAGE_CHANGED) {
    return editInbound(callback.success, { managerId }, undefined);
  }

  const addressed = addressedOf(callback.success);

  if (Predicate.isString(addressed)) return { heard: heardLine(kind, addressed), work: undefined };

  return {
    heard: heardLine(kind, "acted"),
    work: actOnManagerAddressed(addressed, managerId, SLACK_ROUTE.OWN_APP),
  };
}

export function slackManagerRefusal(
  payload: UnparsedWireValue,
  managerId: string,
  why: Exclude<Hearing, typeof HEARING.HEARD>,
) {
  if (why === HEARING.CLOSED) return Effect.void;
  const callback = readEither(EventCallbackSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(callback)) return Effect.void;

  if (heardKind(callback.success.event) !== SLACK_HEARD.DIRECT_MESSAGE) return Effect.void;
  const addressed = addressedOf(callback.success);

  return Predicate.isString(addressed)
    ? Effect.void
    : refuseManagerDirect(addressed, managerId, why);
}

export function slackEventInbound(payload: UnparsedWireValue, retried: boolean) {
  const callback = readEither(EventCallbackSchema, { excess: EXCESS_KEYS.DROP })(payload);

  if (Result.isFailure(callback)) {
    return { heard: heardLine(SLACK_HEARD.OTHER, SLACK_DROP.UNREAD), work: undefined };
  }

  const kind = heardKind(callback.success.event);
  const fired = slackPostFiring(callback.success);

  if (retried) return { heard: heardLine(kind, SLACK_DROP.RETRY), work: fired };

  if (callback.success.event.subtype === SLACK_MESSAGE_CHANGED) {
    return editInbound(callback.success, { team: true }, fired);
  }

  const addressed = addressedOf(callback.success);

  if (Predicate.isString(addressed)) return { heard: heardLine(kind, addressed), work: fired };

  return {
    heard: heardLine(kind, "acted"),
    work: alongsideFired(actOnAddressed(addressed), fired),
  };
}

function turnNotice(turn: SettledAgentTurn): Option.Option<SlackMessageContent> {
  if (turn.failure === TURN_FAILURE.PLAN_LIMIT) return Option.some(plainReply(LIMIT_REACHED_WORDS));

  if (turn.status === TURN_STATUS.FAILED) {
    return Option.some(
      plainReply(
        turn.failure === null ? "The agent failed." : `The agent failed: ${turn.failure}.`,
      ),
    );
  }

  if (turn.status === TURN_STATUS.CANCELED) {
    return Option.some(plainReply("The agent was stopped."));
  }

  return Option.none();
}

const threadOpening = Effect.fnUntraced(function* (manager: Agent, turn: SettledAgentTurn) {
  const line = yield* turnOpeningLine(
    { userId: turn.userId, conversationId: turn.conversationId },
    turn.turnId,
  );

  const fromSlack = Option.filter(
    line,
    ({ metadata }) =>
      metadata !== null && "channel" in metadata && metadata.channel === MESSAGE_CHANNEL.SLACK,
  );

  return Option.isNone(fromSlack)
    ? Option.none<SlackThread>()
    : yield* slackThreadOfLine({ agentId: manager.id, lineId: fromSlack.value.id });
});

export function postTurnToSlack(
  turn: SettledAgentTurn,
  agent: Option.Option<Agent>,
): Effect.Effect<void, never, DatabaseServices | SlackBot> {
  return Effect.gen(function* () {
    const slack = yield* SlackBot;

    if (!slack.configured) return;

    if (Option.isNone(agent)) return;
    const notice = turnNotice(turn);

    if (Option.isNone(notice)) return;

    const thread =
      agent.value.kind === AGENT_KIND.MANAGER
        ? yield* threadOpening(agent.value, turn)
        : yield* currentSlackThread(agent.value.id);

    if (Option.isNone(thread)) return;
    const { channelId, threadTs } = thread.value;
    const { bot } = yield* slackThreadBot(slack, agent.value, { channelId, ts: threadTs });

    if (!bot.connected) return;

    const claimed = yield* claimSlackThreadTurn({
      ...thread.value,
      agentId: agent.value.id,
      turnId: turn.turnId,
    });

    if (Option.isNone(claimed)) return;

    const link = yield* agentLink(turn.userId, agent.value.organizationId, agent.value.id);

    yield* bot.reply(channelId, threadTs, {
      text: notice.value.text,
      blocks: [...notice.value.blocks, slackOpenInBlock(link)],
    });
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("an agent's turn was not posted in Slack", { failure: causeKind(cause) }),
    ),
  );
}
