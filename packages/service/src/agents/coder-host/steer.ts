import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  settleEndedSessionTurn,
  settleRunnerLostTurns,
} from "@repo/database/models/abandoned-turns";
import {
  QUEUE_OUTCOME,
  type QueueOutcome,
  queueSentLine,
  queueWhileBooting,
  resumeAgentQueue,
} from "@repo/database/models/agent-queue-store";
import {
  type Agent,
  type AgentLatestTurn,
  type AgentStoreEffect,
  dispatchMentioningServers,
  latestTurnsOfReached,
  RUNNING_TURN_STATUSES,
  readAgent,
  readAgentOfConversation,
  readAgentRouting,
  taskNamesOf,
  unarchiveAgentFrom,
} from "@repo/database/models/agent-store";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import { type LineFileRead, lineRead } from "@repo/database/models/attached-file-parts";
import { readConversationStoredFile } from "@repo/database/models/conversation-pictures";
import { withdrawUnclaimedDeviceAgentInput } from "@repo/database/models/device-agent-store";
import { underDispatchClaim } from "@repo/database/models/dispatch-claim";
import {
  MANAGER_CHAT_OUTCOME,
  readManagerChatMessageOfLine,
} from "@repo/database/models/manager-chat-messages";
import { sentLineStands } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { withdrawRunnerLine } from "@repo/database/models/runner-line-store";
import { readTaskDescription } from "@repo/database/models/task-store";
import type { AwaitingRunner, WaitedTurn } from "@repo/database/models/turn-state";
import { readAccountNames } from "@repo/database/models/workspace-store";
import {
  type AwaitingLineMetadata,
  type ConversationTarget,
  LINE_WAITS_ON_DEVICE,
  type LineDispatched,
  type LineRefused,
  type LineSender,
  type LostLine,
  STORE_WRITE_EFFECT,
  STORE_WRITE_REFUSAL,
  type StoreWriter,
  storeWriter,
  turnOpeningLine,
  turnWaitingLines,
} from "@repo/database/models/writer";
import { type ConversationRuntime, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { runsGoal } from "@repo/features/agent-goal-model";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { isPlayedType } from "@repo/features/conversation-picture-wire";
import { MENTION_KIND, withoutMemberLinks } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import { leadingCommand, SLASH_COMMAND } from "@repo/features/slash-command";
import type { Task } from "@repo/features/task-wire";
import { causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { sentLineId } from "@repo/wire/host-ids";
import { Clock, Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { memberSenderOf } from "../../auth/caller-connection.js";
import { MESSAGE_CHANNEL, TURN_FAILURE, TURN_STATUS } from "../../core.js";
import { recordServerEvent, SERVER_EVENT } from "../../events/server-events.js";
import { afterResponse } from "../../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { agentSpansAnnotated } from "../../observability/sentry.js";
import { readConversationPictureBytes } from "../../storage/attachment-bytes.js";
import { followAsMessaged } from "../../tasks/task-following.js";
import { handedForMember } from "../agent-reach.js";
import { answerReachOf } from "../answer-reach.js";
import { keptHandedImages, senderLabel, turnContent } from "../attached-files.js";
import { memberMessaged } from "../idle-check-ins.js";
import { mentionedContext, mentionedServers, NO_MENTIONED_READS } from "../mentioned-context.js";
import { readMentioned } from "../mentioned-reads.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import {
  type AgentSessions,
  describeUnreachable,
  RUNTIME_REFUSAL,
  SESSION_SEND_OUTCOME,
  SESSION_TURN,
  type SessionMessage,
  type SessionUnreachable,
  type TypedTurn,
} from "../sessions/agent-sessions.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { messageCredentialMissing } from "./agent-runtime-choice.js";
import { chatOfLine } from "./manager-chat-line.js";
import { harnessOf, nativeRuntimeOfSession } from "./native-runtime.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import {
  failedCallRefusal,
  NativeAgentSessions,
  type QueueSessions,
  refusedLineEnd,
  routedSessions,
} from "./runtime-sessions.js";
import { switchedBeforeSend } from "./switch.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { TURN_PUBLISH, turnPublished } from "./turn-delivery.js";

export interface SteerLine {
  readonly text: string;
  readonly clientKey: string;
  readonly attachments?: readonly HandedFile[] | undefined;
  readonly sender: LineSender;
  readonly metadata?: AwaitingLineMetadata | undefined;
  readonly serverWords?: string | undefined;
  readonly mentionWords?: string | undefined;
  readonly adopts?: readonly string[] | undefined;
  readonly chat?: SteerChat | undefined;
  readonly handedFor?: string | undefined;
  readonly pressedBy?: string | undefined;
}

export interface SteerChat {
  readonly id: string;
  readonly threadRoot: string | null;
  readonly text?: string | undefined;
  readonly inboxMessageId?: string | undefined;
}

export function agentLineSender(agent: Agent): LineSender {
  return {
    kind: MESSAGE_SENDER.AGENT,
    agentId: agent.id,
    name: agentName(agent),
    model: agent.model,
  };
}

export const STEER_OUTCOME = {
  SENT: "sent",
  REPEATED: "repeated",
  QUEUED: "queued",
} as const;

export const STEER_DELIVERY = {
  HELD_WHILE_BOOTING: "held-while-booting",
  NOW: "now",
} as const;

export type SteerDelivery = (typeof STEER_DELIVERY)[keyof typeof STEER_DELIVERY];

type SteerOutcome = (typeof STEER_OUTCOME)[keyof typeof STEER_OUTCOME];

const REFUSAL_OF_SEND_OUTCOME = {
  [SESSION_SEND_OUTCOME.NOT_READY]: HOSTED_REFUSAL.AGENT_NOT_READY,
} as const;

const REFUSAL_OF_UNWRITTEN_LINE = {
  [STORE_WRITE_REFUSAL.NO_CONVERSATION]: HOSTED_REFUSAL.NOT_FOUND,
  [STORE_WRITE_REFUSAL.BUSY]: HOSTED_REFUSAL.UNAVAILABLE,
  [STORE_WRITE_REFUSAL.MESSAGE_REFUSED]: HOSTED_REFUSAL.INVALID_REQUEST,
} as const;

const REFUSAL_OF_UNWRITTEN_CHAT = {
  [MANAGER_CHAT_OUTCOME.NO_CHAT]: HOSTED_REFUSAL.NOT_FOUND,
  [MANAGER_CHAT_OUTCOME.NO_THREAD]: HOSTED_REFUSAL.INVALID_REQUEST,
  [MANAGER_CHAT_OUTCOME.ID_TAKEN]: HOSTED_REFUSAL.UNAVAILABLE,
} as const;

const opensUnclaimed = (agent: Agent) =>
  Effect.map(
    Clock.currentTimeMillis,
    (now) =>
      (agent.descriptionSnapshot === null && agent.prompt === null) ||
      now - agent.createdAt.getTime() > STARTING_GRACE_MILLIS,
  );

const unreached = (failure: SessionUnreachable) =>
  Effect.as(
    Effect.logWarning(
      `the agent's runtime could not be reached to message a coding agent: ${describeUnreachable(failure)}`,
    ),
    { outcome: SESSION_SEND_OUTCOME.FAILED, status: HOSTED_HTTP_STATUS.BAD_GATEWAY } as const,
  );

const FORMER_MEMBER = "A former member";

function chatHeader(name: string, chat: SteerChat): string {
  const thread = chat.threadRoot === null ? "" : ` in thread ${chat.threadRoot}`;

  return `${name}, message ${chat.id}${thread}:`;
}

function threadOf(chat: SteerChat | undefined) {
  return chat === undefined ? undefined : { thread: chat.threadRoot ?? chat.id };
}

function headingOf(label: string | undefined, header: string | undefined): string | undefined {
  const pieces = [label, header].filter((piece) => piece !== undefined);

  return pieces.length === 0 ? undefined : pieces.join("\n");
}

function chatReaderOf(agent: Agent, line: LostLine): string | null {
  return line.sender === MESSAGE_SENDER.SLACK ? agent.userId : line.senderUserId;
}

const chatOfLostLine = (agent: Agent, line: LostLine) => {
  const reader = chatReaderOf(agent, line);

  return agent.kind !== AGENT_KIND.MANAGER || reader === null
    ? Effect.succeed(undefined)
    : Effect.map(
        readManagerChatMessageOfLine(reader, agent.id, line.id),
        Option.match({
          onNone: () => undefined,
          onSome: ({ id, threadRoot, authorName }) => ({ id, threadRoot, authorName }),
        }),
      );
};

interface ChatAuthor {
  readonly userId: string | null;
  readonly name: string;
}

const chatAuthorOf = (
  sender: LineSender,
  chat: SteerChat | undefined,
): Effect.Effect<ChatAuthor | undefined, StoreFailure, DatabaseServices> => {
  if (chat === undefined) return Effect.succeed(undefined);

  if (sender.kind === MESSAGE_SENDER.SLACK) {
    return Effect.succeed({ userId: null, name: sender.name });
  }

  if (sender.kind !== MESSAGE_SENDER.MEMBER) return Effect.succeed(undefined);
  const { userId } = sender;

  return Effect.map(readAccountNames([userId]), (names) => ({
    userId,
    name: names.get(userId) ?? FORMER_MEMBER,
  }));
};

function sentByOwner(userId: string, agent: Agent, sender: LineSender): boolean {
  if (userId !== agent.userId) return false;

  switch (sender.kind) {
    case MESSAGE_SENDER.MEMBER:
      return sender.userId === agent.userId;
    case MESSAGE_SENDER.AGENT:
    case MESSAGE_SENDER.SLACK:
    case MESSAGE_SENDER.GITHUB:
      return false;
    case MESSAGE_SENDER.APP:
    case MESSAGE_SENDER.AUTOMATION:
      return true;
  }
}

const teammateLabel = (agent: Agent, sender: LineSender) => {
  if (
    sender.kind !== MESSAGE_SENDER.MEMBER ||
    (sender.userId === agent.userId && agent.kind !== AGENT_KIND.MANAGER)
  ) {
    return Effect.succeed(undefined);
  }

  const { userId } = sender;

  return Effect.map(
    Effect.all([readAccountNames([userId]), workspaceStepOf(agent.userId, agent.organizationId)], {
      concurrency: "unbounded",
    }),
    ([names, step]) =>
      senderLabel(
        writtenMention(
          { kind: MENTION_KIND.PERSON, userId },
          names.get(userId) ?? FORMER_MEMBER,
          step,
        ),
      ),
  );
};

const runningTurnOf = (agent: Agent) =>
  Effect.map(
    hostedStoreOrUnavailable(latestTurnsOfReached([agent.conversationId])),
    (turns): AgentLatestTurn | undefined => {
      const turn = turns.get(agent.conversationId);

      return turn !== undefined && RUNNING_TURN_STATUSES.has(turn.status) ? turn : undefined;
    },
  );

const settledEnded = (writer: Effect.Effect<StoreWriter>, agent: Agent, turn: AgentLatestTurn) =>
  Effect.gen(function* () {
    const write = yield* writer;
    const now = yield* Clock.currentTimeMillis;
    yield* settleEndedSessionTurn(
      write,
      { id: turn.id, userId: agent.userId, conversationId: agent.conversationId },
      now,
    );
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning(
        `the turn of a coding agent whose session ended was not settled: ${causeKind(cause)}`,
      ),
    ),
  );

const admittedRuntime = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  routing: Effect.Success<ReturnType<typeof readAgentRouting>>,
) {
  if (Option.isNone(routing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { runtime, payer } = routing.value;
  yield* agentSpansAnnotated({
    agentId: agent.id,
    userId,
    workspaceId: agent.organizationId,
    repository: agent.repository,
    harness: runtime,
  });

  const missing =
    harnessOf(runtime) === undefined
      ? undefined
      : yield* hostedStoreOrUnavailable(messageCredentialMissing(agent, { payer }));

  if (missing !== undefined) return yield* Effect.fail(credentialMissing(missing));

  return runtime;
});

interface HandOverOutcome {
  refused: HostedRefusal | undefined;
  kept: LineRefused | undefined;
  waitsOnDevice: boolean;
  ended: boolean;
}

function nothingHandedOver(): HandOverOutcome {
  return { refused: undefined, kept: undefined, waitsOnDevice: false, ended: false };
}

function handOverFailed(
  outcome: HandOverOutcome,
  failed: Parameters<typeof failedCallRefusal>[0] & Parameters<typeof refusedLineEnd>[0],
): false {
  outcome.refused = failedCallRefusal(failed);
  outcome.kept = refusedLineEnd(failed);
  outcome.waitsOnDevice = failed.runtimeRefusal === RUNTIME_REFUSAL.DEVICE_AWAY;

  return false;
}

const handedToHarness = (
  agentSessions: AgentSessions<TypedTurn>,
  sessionId: string | undefined,
  message: SessionMessage<TypedTurn>,
  outcome: HandOverOutcome,
) =>
  Effect.gen(function* () {
    if (sessionId !== undefined) {
      const sent = yield* agentSessions
        .send(sessionId, message)
        .pipe(Effect.catchTag("SessionUnreachable", unreached));

      if (sent.outcome === SESSION_SEND_OUTCOME.ACCEPTED) return true;

      if (sent.outcome === SESSION_SEND_OUTCOME.FAILED) return handOverFailed(outcome, sent);

      if (sent.outcome !== SESSION_SEND_OUTCOME.RETIRED) {
        outcome.refused = REFUSAL_OF_SEND_OUTCOME[sent.outcome];

        return false;
      }
    }

    const opened = yield* agentSessions
      .open(message)
      .pipe(Effect.catchTag("SessionUnreachable", unreached));

    const taken =
      opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED || handOverFailed(outcome, opened);

    outcome.ended = sessionId !== undefined && !outcome.waitsOnDevice;

    return taken;
  });

const heldTaskOf = (userId: string, agent: Agent) =>
  agent.taskId === null
    ? Effect.succeed(Option.some<Task | undefined>(undefined))
    : readTaskDescription(userId, agent.taskId);

const refusalNow = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  handedFor?: string,
) {
  const { taskId } = agent;

  if (handedFor !== undefined && !(yield* handedForMember(handedFor, agent))) {
    return HOSTED_REFUSAL.NOT_PERMITTED;
  }

  if (taskId !== null && !(yield* taskNamesOf(userId, [taskId])).has(taskId)) {
    return HOSTED_REFUSAL.NOT_FOUND;
  }

  const now = yield* readAgent(userId, agent.id);

  return Option.isNone(now) || now.value.archivedAt !== null ? HOSTED_REFUSAL.NOT_FOUND : undefined;
});

export interface SteerWritten {
  readonly outcome: SteerOutcome;
  readonly txid?: string;
  readonly sent?: { readonly runtime: ConversationRuntime; readonly turnRunning: boolean };
}

const heldWhileBooting = Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  line: SteerLine,
) {
  const queued = yield* hostedStoreOrUnavailable(
    queueWhileBooting(agent.id, userId, queuedLineOf(line)),
  );

  if (Option.isNone(queued)) return undefined;

  return yield* queuedAnswer(queued.value);
});

const heldBehindSwitch = Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  line: SteerLine,
) {
  return yield* queuedAnswer(
    yield* hostedStoreOrUnavailable(queueSentLine(agent.id, userId, queuedLineOf(line))),
  );
});

function queuedLineOf(line: SteerLine) {
  return {
    id: randomUUID(),
    sendKey: line.clientKey,
    text: line.text,
    attachments: line.attachments,
    line: {
      sender: line.sender,
      ...(line.metadata === undefined ? undefined : { metadata: line.metadata }),
      ...(line.serverWords === undefined ? undefined : { serverWords: line.serverWords }),
      ...(line.mentionWords === undefined ? undefined : { mentionWords: line.mentionWords }),
      ...(line.adopts === undefined ? undefined : { adopts: line.adopts }),
      ...(line.chat === undefined ? undefined : { chat: line.chat }),
    },
  };
}

function queuedAnswer(outcome: QueueOutcome) {
  return outcome === QUEUE_OUTCOME.FULL
    ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
    : Effect.succeed({ outcome: STEER_OUTCOME.QUEUED } satisfies SteerWritten);
}

export const steerAgent = (
  agentSessions: AgentSessions<TypedTurn>,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  line: SteerLine,
) =>
  Effect.map(
    steerAgentWritten(agentSessions, writer, userId, agent, line),
    (written) => written.outcome,
  );

export const steerAgentWritten = /* @__PURE__ */ Effect.fn("web/steerAgent")(function* (
  agentSessions: AgentSessions<TypedTurn>,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  asked: SteerLine,
  delivery: SteerDelivery = STEER_DELIVERY.HELD_WHILE_BOOTING,
): Effect.fn.Return<
  SteerWritten,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const newest = asked.adopts?.at(-1);
  const minted = asked.chat ?? (yield* chatOfLine(userId, agent, asked));
  const steered = minted === undefined ? asked : { ...asked, chat: minted };
  const line = newest === undefined ? steered : { ...steered, clientKey: newest };

  const target = { userId: agent.userId, conversationId: agent.conversationId };
  yield* reconciledBeforeWrite(agent);

  const read = yield* Effect.all(
    {
      routing: Effect.result(hostedStoreOrUnavailable(readAgentRouting(userId, agent.id))),
      repeated: Effect.result(
        hostedStoreOrUnavailable(
          sentLineStands(agent.userId, agent.conversationId, sentLineId(line.clientKey)),
        ),
      ),
      task: Effect.result(hostedStoreOrUnavailable(heldTaskOf(userId, agent))),
      sessionId: Effect.result(hostedStoreOrUnavailable(recordedRuntimeSession(target))),
      running: Effect.result(runningTurnOf(agent)),
      label: Effect.result(hostedStoreOrUnavailable(teammateLabel(agent, line.sender))),
      author: Effect.result(hostedStoreOrUnavailable(chatAuthorOf(line.sender, line.chat))),
    },
    { concurrency: "unbounded" },
  );

  const routing = yield* Effect.fromResult(read.routing);

  const runtime = yield* admittedRuntime(userId, agent, routing);

  if (!runsGoal(runtime) && leadingCommand(line.text)?.name === SLASH_COMMAND.GOAL) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (yield* Effect.fromResult(read.repeated)) return { outcome: STEER_OUTCOME.REPEATED };

  if (
    line.handedFor !== undefined &&
    !(yield* hostedStoreOrUnavailable(handedForMember(line.handedFor, agent)))
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const held = yield* Effect.fromResult(read.task);

  if (Option.isNone(held)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const task = held.value;

  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const standing = Option.getOrUndefined(routing);

  if (standing?.pendingSwitch != null && (yield* Effect.fromResult(read.running)) === undefined) {
    const switched = yield* switchedBeforeSend(agent, standing.runtime);

    if (Option.isSome(switched)) {
      return yield* steerAgentWritten(
        agentSessions,
        writer,
        userId,
        switched.value,
        asked,
        delivery,
      );
    }
  }

  if (delivery === STEER_DELIVERY.HELD_WHILE_BOOTING) {
    const queued = yield* heldWhileBooting(userId, agent, steered);

    if (queued !== undefined) return queued;

    const pending = Option.getOrUndefined(routing)?.pendingSwitch ?? null;

    if (pending !== null && (yield* Effect.fromResult(read.running)) !== undefined) {
      return yield* heldBehindSwitch(userId, agent, steered);
    }
  }

  if (line.metadata?.channel !== MESSAGE_CHANNEL.CARRY_ON) {
    yield* resendLostLines(agentSessions, writer, userId, agent);
  }

  const reviewers = line.sender.kind === MESSAGE_SENDER.GITHUB;

  const pointed =
    line.mentionWords ??
    (line.metadata?.channel === MESSAGE_CHANNEL.AGENT_MESSAGE
      ? withoutMemberLinks(line.text)
      : line.text);

  const mentionedRead = yield* Effect.result(
    reviewers
      ? Effect.succeed(NO_MENTIONED_READS)
      : hostedStoreOrUnavailable(
          readMentioned(userId, pointed, {
            task,
            workspaceId: agent.organizationId,
            reach: answerReachOf(agent),
          }),
        ),
  );

  const sessionId =
    (yield* Effect.fromResult(read.sessionId)) ??
    (yield* hostedStoreOrUnavailable(recordedRuntimeSession(target)));

  if (sessionId === undefined && !(yield* opensUnclaimed(agent))) {
    return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  }

  const reads = yield* Effect.fromResult(mentionedRead);

  const mentioned = reviewers ? undefined : mentionedContext(pointed, task, reads);

  const running = yield* Effect.fromResult(read.running);
  const label = yield* Effect.fromResult(read.label);
  const author = yield* Effect.fromResult(read.author);

  const chat =
    line.chat === undefined || author === undefined
      ? undefined
      : {
          id: line.chat.id,
          inReplyTo: line.chat.threadRoot,
          agentId: agent.id,
          userId: author.userId ?? userId,
          authorUserId: author.userId,
          authorName: author.name,
          text: line.chat.text,
          inboxMessageId: line.chat.inboxMessageId,
        };

  const heading = headingOf(
    label,
    chat === undefined
      ? undefined
      : chatHeader(chat.authorName, { id: chat.id, threadRoot: chat.inReplyTo }),
  );

  const attachments = yield* hostedStoreOrUnavailable(
    keptHandedImages(target, line.attachments ?? []),
  );

  const outcome = nothingHandedOver();

  const message = {
    conversationId: agent.conversationId,
    turn: SESSION_TURN.TYPED,
    ...(line.metadata?.channel === MESSAGE_CHANNEL.VOICE ? { spoken: true } : undefined),
    message: turnContent(line.text, attachments, mentioned, heading),
    lineId: sentLineId(line.clientKey),
    ...threadOf(line.chat),
  };

  const send = handedToHarness(agentSessions, sessionId, message, outcome);

  const handOver = Effect.flatMap(refusalNow(userId, agent, line.handedFor), (refusal) => {
    if (refusal === undefined) return send;
    outcome.refused = refusal;

    return Effect.succeed(false);
  });

  const services = yield* Effect.context<DatabaseServices>();
  const keepsRefused = line.sender.kind === MESSAGE_SENDER.MEMBER || line.pressedBy !== undefined;

  const servers =
    reviewers || !sentByOwner(userId, agent, line.sender)
      ? []
      : mentionedServers(
          line.serverWords ?? line.text,
          task === undefined ? agent.repository : (task.repository ?? null),
        );

  const dispatch = dispatchMentioningServers(userId, agent.id, servers, handOver).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(
          `a message mentioning servers was not handed over, its servers unwritten: ${causeKind(cause)}`,
        ),
        false,
      ),
    ),
    Effect.map(
      (taken): LineDispatched =>
        taken ||
        (outcome.waitsOnDevice && LINE_WAITS_ON_DEVICE) ||
        (keepsRefused ? (outcome.kept ?? false) : false),
    ),
    Effect.provide(services),
  );

  if (agent.kind === AGENT_KIND.MANAGER && keepsRefused) {
    yield* hostedStoreOrUnavailable(resumeAgentQueue(userId, agent.id));
  }

  const written = yield* hostedStoreOrUnavailable(
    Effect.flatMap(writer, (write) =>
      write.writeAwaitingLine(target, { ...line, attachments, mentioned, chat }, dispatch),
    ),
  );

  if (Result.isFailure(written)) {
    const { failure } = written;

    return yield* Effect.fail(
      failure.refusal === STORE_WRITE_REFUSAL.CHAT_REFUSED
        ? REFUSAL_OF_UNWRITTEN_CHAT[failure.chat]
        : REFUSAL_OF_UNWRITTEN_LINE[failure.refusal],
    );
  }

  if (outcome.ended && running !== undefined) yield* settledEnded(writer, agent, running);

  if (Option.isNone(written.success))
    return yield* Effect.fail(outcome.refused ?? HOSTED_REFUSAL.UNAVAILABLE);
  const { txid, effect, id } = written.success.value;

  if (outcome.ended && running !== undefined) {
    yield* hostedStoreOrUnavailable(
      Effect.flatMap(writer, (write) => write.requeueLine(target, id)),
    );
  }

  const sent =
    effect === STORE_WRITE_EFFECT.WRITTEN
      ? { sent: { runtime, turnRunning: running?.status === TURN_STATUS.RUNNING } }
      : undefined;

  return txid === undefined
    ? { outcome: STEER_OUTCOME.SENT, ...sent }
    : { outcome: STEER_OUTCOME.SENT, txid, ...sent };
});

export const agentTakingMessage = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  read: (userId: string, agentId: string) => AgentStoreEffect<Option.Option<Agent>>,
) {
  const agent = yield* read(userId, agentId);

  if (Option.isNone(agent) || agent.value.archivedAt === null) return agent;
  yield* unarchiveAgentFrom(userId, agentId, agent.value.archivedAt);

  return yield* read(userId, agentId);
});

const handedFileOf = (conversationId: string, file: LineFileRead) =>
  Effect.gen(function* () {
    const { name, mediaType, kept } = file;

    if (file.data !== undefined) return [{ name, mediaType, data: file.data, kept }];

    if (kept === undefined || !("id" in kept)) return [];

    if (isPlayedType(mediaType)) {
      const stored = yield* readConversationStoredFile(conversationId, kept.id);

      return Option.isNone(stored)
        ? []
        : [{ name, mediaType, data: "", kept, stored: stored.value }];
    }

    const picture = yield* readConversationPictureBytes(conversationId, kept.id);

    return Option.isNone(picture)
      ? []
      : [{ name, mediaType, data: Buffer.from(picture.value.bytes).toString("base64"), kept }];
  });

export const lostLineMessage = (target: ConversationTarget, agent: Agent, line: LostLine) =>
  Effect.gen(function* () {
    const read = lineRead(line.parts);

    const files = yield* Effect.forEach(read.files, (file) =>
      handedFileOf(target.conversationId, file),
    );

    const label =
      line.sender === MESSAGE_SENDER.MEMBER && line.senderUserId !== null
        ? yield* teammateLabel(agent, { kind: MESSAGE_SENDER.MEMBER, userId: line.senderUserId })
        : undefined;

    const chat = yield* chatOfLostLine(agent, line);

    const heading = headingOf(
      label,
      chat === undefined ? undefined : chatHeader(chat.authorName, chat),
    );

    const message: SessionMessage<TypedTurn> = {
      conversationId: target.conversationId,
      turn: SESSION_TURN.TYPED,
      ...(line.metadata !== null &&
      "channel" in line.metadata &&
      line.metadata.channel === MESSAGE_CHANNEL.VOICE
        ? { spoken: true }
        : undefined),
      message: turnContent(read.text, files.flat(), read.mentioned, heading),
      lineId: line.clientId,
      ...threadOf(chat),
    };

    return message;
  });

export const turnRetried = /* @__PURE__ */ Effect.fn("web/turnRetried")(function* (
  turn: {
    readonly userId: string;
    readonly conversationId: string;
    readonly turnId: string;
  },
  replayed = false,
) {
  const target = { userId: turn.userId, conversationId: turn.conversationId };
  const agent = yield* readAgentOfConversation(turn.userId, turn.conversationId);

  if (Option.isNone(agent)) return false;
  const routing = yield* readAgentRouting(turn.userId, agent.value.id);
  const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

  if (runtime === undefined) return false;
  const native = yield* Effect.serviceOption(NativeAgentSessions);

  const reached = Option.flatMap(native, (service) =>
    service.sessions(runtime, agent.value.userId),
  );

  if (Option.isNone(reached)) return false;
  const sessionId = yield* recordedRuntimeSession(target);

  if (sessionId === undefined || nativeRuntimeOfSession(sessionId) === undefined) return false;
  const opening = yield* turnOpeningLine(target, turn.turnId);
  const waiting = yield* turnWaitingLines(target, turn.turnId);
  const [first, ...rest] = Option.isSome(opening) ? [opening.value, ...waiting] : waiting;

  if (first === undefined) return false;
  const message = yield* lostLineMessage(target, agent.value, first);
  const sessions = yield* reached.value;
  const sent = yield* sessions.retry(sessionId, message, replayed);

  if (sent.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return false;

  for (const each of rest) {
    yield* sessions.send(sessionId, yield* lostLineMessage(target, agent.value, each));
  }

  return true;
});

export const handWaitedTurnsOn = /* @__PURE__ */ Effect.fnUntraced(function* (
  released: readonly WaitedTurn[],
) {
  yield* Effect.forEach(
    released,
    (turn) =>
      turn.status === TURN_STATUS.QUEUED
        ? turnPublished(turn, TURN_PUBLISH.UNKEYED)
        : afterResponse(
            "a waited turn's retry",
            turnRetried(turn).pipe(
              Effect.flatMap((went) =>
                went
                  ? Effect.void
                  : Effect.logWarning("a turn past its limit's reset was not retried"),
              ),
              Effect.catch((failure) =>
                Effect.logWarning(`a turn past its limit's reset was not retried: ${failure._tag}`),
              ),
              Effect.annotateLogs({ conversationId: turn.conversationId, turnId: turn.turnId }),
            ),
          ),
    { discard: true },
  );
});

const refusedOnReturn = (
  writer: StoreWriter,
  turn: AwaitingRunner,
  refused: LineRefused["refused"] | undefined,
) =>
  Effect.gen(function* () {
    const failureDetail = refused?.failureDetail ?? REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE;

    const failure =
      refused === undefined
        ? TURN_FAILURE.SANDBOX
        : refused.failure === TURN_FAILURE.PLAN_LIMIT
          ? TURN_FAILURE.PLAN_LIMIT
          : TURN_FAILURE.MODEL;

    yield* Effect.logWarning(`a returned device's waiting turn was refused: ${failureDetail}`);
    yield* settleRunnerLostTurns(
      writer,
      turn.conversationId,
      yield* Clock.currentTimeMillis,
      failureDetail,
      new Set([turn.turnId]),
      failure,
    );
  });

const waitingLinesHanded = /* @__PURE__ */ Effect.fnUntraced(function* (
  sessionsFor: QueueSessions,
  turn: AwaitingRunner,
) {
  const target = { userId: turn.userId, conversationId: turn.conversationId };
  const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
  const released = yield* writer.releaseTurnFromDevice(target, turn.turnId);

  if (!Result.isSuccess(released) || !released.success) return false;
  const found = yield* readAgentOfConversation(turn.userId, turn.conversationId);

  if (Option.isNone(found)) return false;
  const agent = found.value;
  const agentSessions = yield* sessionsFor(turn.userId);
  const lines = yield* turnWaitingLines(target, turn.turnId);
  yield* withdrawUnclaimedDeviceAgentInput(turn.userId, agent.id);

  for (const [index, line] of lines.entries()) {
    yield* withdrawRunnerLine(turn.userId, agent.id, line.clientId);
    const message = yield* lostLineMessage(target, agent, line);
    const sessionId = yield* recordedRuntimeSession(target);
    const outcome = nothingHandedOver();

    if (yield* handedToHarness(agentSessions, sessionId, message, outcome)) continue;

    if (outcome.waitsOnDevice) {
      yield* writer.holdQueuedTurnsForDevice(target);

      return false;
    }

    if (index === 0) {
      yield* refusedOnReturn(writer, turn, outcome.kept?.refused);

      return false;
    }

    yield* Effect.logWarning("a returned device's later message was refused and waits its turn");

    return true;
  }

  return true;
});

const deliveredToDevice = (sessionsFor: QueueSessions, turn: AwaitingRunner) =>
  Effect.flatMap(
    underDispatchClaim(turn.conversationId, waitingLinesHanded(sessionsFor, turn)),
    (handed) => (handed ? turnPublished(turn, TURN_PUBLISH.UNKEYED) : Effect.void),
  );

export const handDeviceTurnsOn = (sessionsFor: QueueSessions, turns: readonly AwaitingRunner[]) =>
  Effect.forEach(
    turns,
    (turn) =>
      deliveredToDevice(sessionsFor, turn).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning(`a returned device's turn was not delivered: ${causeKind(cause)}`),
        ),
        Effect.annotateLogs({ conversationId: turn.conversationId, turnId: turn.turnId }),
      ),
    { discard: true },
  );

export const resendLostLines = /* @__PURE__ */ Effect.fn("web/resendLostLines")(function* (
  agentSessions: AgentSessions<TypedTurn>,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  cutOff?: string,
): Effect.fn.Return<readonly string[], HostedRefusal, DatabaseServices> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const outcome = nothingHandedOver();
  const services = yield* Effect.context<DatabaseServices>();

  const dispatch = (line: LostLine) =>
    Effect.gen(function* () {
      const routing = yield* hostedStoreOrUnavailable(readAgentRouting(userId, agent.id));
      yield* admittedRuntime(userId, agent, routing);
      const refusal = yield* hostedStoreOrUnavailable(refusalNow(userId, agent));

      if (refusal !== undefined) return yield* Effect.fail(refusal);
      const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

      if (sessionId === undefined && !(yield* opensUnclaimed(agent))) {
        return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
      }

      const message = yield* hostedStoreOrUnavailable(lostLineMessage(target, agent, line));
      const taken = yield* handedToHarness(agentSessions, sessionId, message, outcome);

      return taken || (outcome.waitsOnDevice && LINE_WAITS_ON_DEVICE);
    }).pipe(
      Effect.catch((refusal: HostedRefusal) =>
        Effect.sync(() => {
          outcome.refused = refusal;

          return false;
        }),
      ),
      Effect.catchCause((cause) =>
        Effect.as(
          Effect.logWarning(`a lost line was not handed over again: ${causeKind(cause)}`),
          false,
        ),
      ),
      Effect.provide(services),
    );

  const resent = yield* hostedStoreOrUnavailable(
    Effect.flatMap(writer, (write) => write.resendLostLines(target, dispatch, cutOff)),
  );

  if (Result.isFailure(resent)) {
    return yield* Effect.fail(REFUSAL_OF_UNWRITTEN_LINE[resent.failure.refusal]);
  }

  if (resent.success.stopped) {
    return yield* Effect.fail(outcome.refused ?? HOSTED_REFUSAL.UNAVAILABLE);
  }

  return resent.success.taken;
});

const resentOnRepeat = (
  agentSessions: AgentSessions<TypedTurn>,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
) =>
  resendLostLines(agentSessions, writer, userId, agent).pipe(
    Effect.catch((refusal: HostedRefusal) =>
      Effect.logWarning(`a repeated line's lost lines were not handed over: ${refusal.error}`),
    ),
  );

export const steerMemberWords = /* @__PURE__ */ Effect.fn("web/steerMemberWords")(function* (
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  line: Omit<SteerLine, "sender">,
  retry = false,
) {
  const agentSessions = yield* routedSessions<TypedTurn>(userId);

  if (
    retry &&
    (yield* resendLostLines(agentSessions, writer, userId, agent)).includes(
      sentLineId(line.adopts?.at(-1) ?? line.clientKey),
    )
  ) {
    const sent: SteerWritten = { outcome: STEER_OUTCOME.SENT };

    return sent;
  }

  const written = yield* steerAgentWritten(agentSessions, writer, userId, agent, {
    ...line,
    sender: yield* memberSenderOf(userId),
  });

  if (written.outcome === STEER_OUTCOME.REPEATED) {
    if (!retry) yield* resentOnRepeat(agentSessions, writer, userId, agent);

    return written;
  }

  yield* followAsMessaged(userId, agent);
  yield* memberMessaged(userId);

  if (written.sent !== undefined) {
    yield* recordServerEvent(
      SERVER_EVENT.MESSAGE_SEND,
      { userId, workspaceId: agent.organizationId },
      {
        runtime: written.sent.runtime,
        machine: agent.machine ?? AGENT_MACHINE.VERCEL,
        agent_kind: agent.kind,
        turn_running: written.sent.turnRunning,
        queued: false,
      },
    );
  }

  return written;
});
