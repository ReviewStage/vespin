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
import { AGENT_KIND, agentMessageOneWay, agentMessageWords } from "@repo/features/agent-wire";
import {
  answeredAsk,
  answerWords,
  chatAnswerSaid,
  threadLineSaid,
} from "@repo/features/inbox-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { taskKey } from "@repo/features/workspace-key";
import { MESSAGE_CHANNEL, THREAD_LINE_EVENT, type ThreadLineMetadata } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { Effect, Option } from "effect";
import { type ChatAnswer, readChatAnswers, readThreadLine } from "../../inbox/inbox-store.js";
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

function manages(agent: Agent): boolean {
  return agent.kind === AGENT_KIND.MANAGER;
}

function readerOf(agent: Agent, line: LineCause): string | null {
  return line.sender === MESSAGE_SENDER.SLACK ? agent.userId : line.senderUserId;
}

function threadLineOf({ metadata }: LineCause): ThreadLineMetadata | undefined {
  return metadata !== null && "channel" in metadata && metadata.channel === MESSAGE_CHANNEL.THREAD
    ? metadata
    : undefined;
}

const threadPlaceOf = (agent: Agent, line: LineCause) =>
  Effect.gen(function* () {
    const reader = readerOf(agent, line);
    const thread = threadLineOf(line);

    if (reader === null || thread === undefined) return {};

    const found = yield* readThreadLine(yield* memberDb(reader), agent.id, {
      itemId: thread.item_id,
      lineId: line.clientId,
    });

    if (Option.isNone(found)) return {};
    const { key, answer } = found.value;

    return {
      thread: key,
      askAnswer: answer === undefined ? undefined : askAnswerOf(answer),
    };
  });

const chatPlaceOf = (agent: Agent, line: LineCause) =>
  Effect.gen(function* () {
    const reader = readerOf(agent, line);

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
    Effect.all(
      [
        manages(agent) ? chatPlaceOf(agent, line) : threadPlaceOf(agent, line),
        memberMentionOf(agent, line),
        taskKeyShown(agent),
      ],
      { concurrency: "unbounded" },
    ),
    ([place, sender, task]): TurnEvent => ({ kind: TURN_EVENT.MEMBER, ...place, sender, task }),
  );

const relayedFrom = (agent: Agent, line: LineCause): EventEffect<string | undefined> =>
  manages(agent)
    ? Effect.map(
        lineFromMessageIds(
          { userId: agent.userId, agentId: agent.id, conversationId: agent.conversationId },
          line.id,
        ),
        (ids) => (ids.length === 0 ? FROM_MESSAGE_NONE : ids.join(", ")),
      )
    : Effect.succeed(undefined);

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
        ? Effect.succeed({
            kind: TURN_EVENT.TIMER,
            id: line.clientId,
            from: manages(agent) ? FROM_MESSAGE_NONE : undefined,
          })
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

function saidUnder(
  agent: Agent,
  line: LineCause,
  event: TurnEvent,
): ((text: string) => string | undefined) | undefined {
  if (event.kind !== TURN_EVENT.MEMBER) return undefined;

  if (manages(agent)) return event.askAnswer === undefined ? undefined : chatAnswerSaid;
  const thread = threadLineOf(line);

  if (thread === undefined || event.thread === undefined) return undefined;

  return thread.event === THREAD_LINE_EVENT.MESSAGE || event.askAnswer !== undefined
    ? (text) => threadLineSaid(text, thread.event)
    : undefined;
}

function saidBeside(
  agent: Agent,
  line: LineCause,
  event: TurnEvent,
  content: readonly ContentBlock[],
): readonly ContentBlock[] {
  const saidOf = saidUnder(agent, line, event);

  if (saidOf === undefined) return content;

  const headed = content.findIndex(
    (block) => block.type === "text" && saidOf(block.text) !== undefined,
  );

  return content.flatMap((block, at) => {
    const said = at === headed && block.type === "text" ? saidOf(block.text) : undefined;

    if (said === undefined) return [block];

    return said === "" ? [] : [{ type: "text" as const, text: said }];
  });
}

function staysWords(agent: Agent, line: LineCause, event: TurnEvent, route: CommandRoute): boolean {
  switch (event.kind) {
    case TURN_EVENT.AGENT:
      return manages(agent) || agentMessageWords(lineRead(line.parts).text) !== undefined;
    case TURN_EVENT.MEMBER:
      return manages(agent)
        ? route === COMMAND_ROUTE.COMPACT || route === COMMAND_ROUTE.GOAL
        : line.sender === MESSAGE_SENDER.MEMBER && line.senderUserId !== agent.userId;
    case TURN_EVENT.TIMER:
    case TURN_EVENT.AUTOMATION:
    case TURN_EVENT.APP:
      return false;
  }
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

    const line = Option.getOrUndefined(found);
    const event = line === undefined ? APP_EVENT : yield* eventOf(agent, line);
    const mentioned = line === undefined ? undefined : lineRead(line.parts).mentioned;
    const said = line === undefined ? content : saidBeside(agent, line, event, content);

    const notes: readonly ContentBlock[] =
      mentioned === undefined ? [] : [{ type: "text", text: withoutEnvelopeTags(mentioned) }];

    const command = blocksWithoutEnvelopeTags(content);

    const enveloped = [...turnEnvelope(clock, [{ event, content: said }]), ...notes];

    return {
      routeAllowed: (route) =>
        line !== undefined && staysWords(agent, line, event, route) ? COMMAND_ROUTE.WORDS : route,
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
