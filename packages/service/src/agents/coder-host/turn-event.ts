import type { ContentBlock } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { lineRead } from "@repo/database/models/attached-file-parts";
import { FROM_MESSAGE_NONE, lineFromMessageIds } from "@repo/database/models/from-message";
import { readManagerChatMessageOfLine } from "@repo/database/models/manager-chat-messages";
import { taskKeyOfAgent } from "@repo/database/models/task-number-store";
import { readAccountName } from "@repo/database/models/workspace-store";
import { type LineCause, readLineCause } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { agentMessageOneWay } from "@repo/features/agent-wire";
import { answeredAsk, answerWords, chatAnswerSaid } from "@repo/features/inbox-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { taskKey } from "@repo/features/workspace-key";
import { sentLineId } from "@repo/wire/host-ids";
import { Effect, Option } from "effect";
import { type ChatAnswer, readChatAnswers } from "../../inbox/inbox-store.js";
import type { TurnClock } from "../agent-runtime/standing-context.js";
import { workspaceNamingOf, workspaceStepOf, writtenMention } from "../written-mentions.js";
import { COMMAND_ROUTE, type CommandRoute } from "./harness-commands.js";
import { MANAGER_INTRO_KEY } from "./manager-intro-key.js";
import {
  type AskAnswerShown,
  blocksWithoutEnvelopeTags,
  TURN_EVENT,
  type TurnEvent,
  turnEnvelope,
  withoutEnvelopeTags,
} from "./turn-envelope.js";

type EventEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const FORMER_MEMBER = "A former member";

const GITHUB_NAME = "GitHub";

const INTRODUCTION_LINE = sentLineId(MANAGER_INTRO_KEY);

const APP_EVENT: TurnEvent = { kind: TURN_EVENT.APP, sender: PRODUCT_NAME };

function askAnswerOf({ key, ask, answers }: ChatAnswer): AskAnswerShown {
  const answered = answeredAsk(ask, answers);
  const picks = answered.picks.map(({ label }) => label).join(", ");

  return { key, choice: picks === "" ? answerWords(answered) : picks };
}

const chatPlaceOf = (agent: Agent, line: LineCause) =>
  Effect.gen(function* () {
    const reader = line.sender === MESSAGE_SENDER.SLACK ? agent.userId : line.senderUserId;

    if (reader === null) return { from: FROM_MESSAGE_NONE };
    const db = yield* memberDb(reader);
    const said = yield* readManagerChatMessageOfLine(db, agent.id, line.id);

    if (Option.isNone(said)) return { from: FROM_MESSAGE_NONE };
    const { id, threadRoot, inboxMessageId } = said.value;

    const answer =
      inboxMessageId === null
        ? undefined
        : (yield* readChatAnswers(db, agent.id, [inboxMessageId])).get(inboxMessageId);

    return {
      from: id,
      thread: threadRoot ?? undefined,
      askAnswer: answer === undefined ? undefined : askAnswerOf(answer),
    };
  });

const memberMentionOf = (agent: Agent, line: LineCause): EventEffect<string> => {
  const userId = line.senderUserId;

  if (userId === null) return Effect.succeed(line.senderName ?? FORMER_MEMBER);

  return Effect.map(
    Effect.all([readAccountName(userId), workspaceStepOf(agent.userId, agent.organizationId)]),
    ([name, step]) =>
      writtenMention({ kind: MENTION_KIND.PERSON, userId }, name ?? FORMER_MEMBER, step),
  );
};

const taskKeyShown = (agent: Agent) =>
  Effect.gen(function* () {
    if (agent.taskId === null) return undefined;
    const found = yield* taskKeyOfAgent(yield* memberDb(agent.userId), agent.id);

    if (Option.isNone(found)) return undefined;
    const { name } = yield* workspaceNamingOf(agent.userId, agent.organizationId);

    return taskKey(name, found.value.number);
  });

const memberEvent = (agent: Agent, line: LineCause) =>
  Effect.map(
    Effect.all([chatPlaceOf(agent, line), memberMentionOf(agent, line), taskKeyShown(agent)], {
      concurrency: "unbounded",
    }),
    ([place, sender, task]): TurnEvent => ({ kind: TURN_EVENT.MEMBER, ...place, sender, task }),
  );

const relayedFrom = (agent: Agent, line: LineCause) =>
  Effect.map(
    lineFromMessageIds(
      { userId: agent.userId, agentId: agent.id, conversationId: agent.conversationId },
      line.id,
    ),
    (ids) => (ids.length === 0 ? FROM_MESSAGE_NONE : ids.join(", ")),
  );

const agentEvent = (agent: Agent, line: LineCause, agentId: string) =>
  Effect.map(
    Effect.all([relayedFrom(agent, line), workspaceStepOf(agent.userId, agent.organizationId)]),
    ([from, step]): TurnEvent => ({
      kind: TURN_EVENT.AGENT,
      from,
      agentId: agentMessageOneWay(lineRead(line.parts).text) ? undefined : agentId,
      sender: writtenMention(
        { kind: MENTION_KIND.AGENT, agentId },
        line.senderName ?? "An agent",
        step,
      ),
    }),
  );

function bookedItself(agent: Agent, line: LineCause): boolean {
  return line.senderAgentId === agent.id;
}

const eventOf = (agent: Agent, line: LineCause): EventEffect<TurnEvent> => {
  switch (line.sender) {
    case MESSAGE_SENDER.MEMBER:
    case MESSAGE_SENDER.SLACK:
      return memberEvent(agent, line);
    case MESSAGE_SENDER.AGENT:
      if (line.senderAgentId === null || line.clientId === INTRODUCTION_LINE) {
        return Effect.succeed(APP_EVENT);
      }

      return bookedItself(agent, line)
        ? Effect.succeed({ kind: TURN_EVENT.TIMER, id: line.clientId, from: FROM_MESSAGE_NONE })
        : agentEvent(agent, line, line.senderAgentId);
    case MESSAGE_SENDER.AUTOMATION:
      return Effect.map(relayedFrom(agent, line), (from) => ({
        kind: TURN_EVENT.AUTOMATION,
        id: line.senderAutomationId ?? line.clientId,
        from,
      }));
    case MESSAGE_SENDER.GITHUB:
      return Effect.succeed({ kind: TURN_EVENT.APP, sender: GITHUB_NAME });
    case MESSAGE_SENDER.APP:
    case null:
      return Effect.succeed(APP_EVENT);
  }
};

function saidBeside(event: TurnEvent, content: readonly ContentBlock[]): readonly ContentBlock[] {
  if (event.kind !== TURN_EVENT.MEMBER || event.askAnswer === undefined) return content;

  return content.flatMap((block) => {
    const said = block.type === "text" ? chatAnswerSaid(block.text) : undefined;

    if (said === undefined) return [block];

    return said === "" ? [] : [{ type: "text" as const, text: said }];
  });
}

function routeAllowed(event: TurnEvent, route: CommandRoute): CommandRoute {
  const controls = route === COMMAND_ROUTE.COMPACT || route === COMMAND_ROUTE.GOAL;

  return event.kind === TURN_EVENT.AGENT || (event.kind === TURN_EVENT.MEMBER && controls)
    ? COMMAND_ROUTE.WORDS
    : route;
}

interface EnvelopedLine {
  readonly routeAllowed: (route: CommandRoute) => CommandRoute;
  readonly content: readonly ContentBlock[];
  readonly contentOn: (route: CommandRoute) => readonly ContentBlock[];
}

export const envelopedLine = (
  agent: Agent,
  lineId: string,
  content: readonly ContentBlock[],
  clock: TurnClock | undefined,
): EventEffect<EnvelopedLine> =>
  Effect.gen(function* () {
    const found = yield* readLineCause(
      { userId: agent.userId, conversationId: agent.conversationId },
      lineId,
    );

    const event = Option.isNone(found) ? APP_EVENT : yield* eventOf(agent, found.value);

    const mentioned = Option.isNone(found) ? undefined : lineRead(found.value.parts).mentioned;

    const notes: readonly ContentBlock[] =
      mentioned === undefined ? [] : [{ type: "text", text: withoutEnvelopeTags(mentioned) }];

    const command = blocksWithoutEnvelopeTags(content);

    const enveloped = [
      ...turnEnvelope(clock, [{ event, content: saidBeside(event, content) }]),
      ...notes,
    ];

    return {
      routeAllowed: (route) => routeAllowed(event, route),
      content: enveloped,
      contentOn: (route) => {
        switch (route) {
          case COMMAND_ROUTE.WORDS:
          case COMMAND_ROUTE.ESCAPED:
            return enveloped;
          case COMMAND_ROUTE.BARE:
            return [...turnEnvelope(clock, [{ event, content: [] }]), ...notes, ...command];
          case COMMAND_ROUTE.COMPACT:
          case COMMAND_ROUTE.GOAL:
            return [...command, ...notes];
        }
      },
    };
  });
