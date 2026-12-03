import type { DatabaseServices } from "@repo/database/core/query";
import {
  agentBootHandedOff,
  agentBootOf,
  endAgentBoot,
} from "@repo/database/models/agent-boot-store";
import {
  type AgentQueueRead,
  agentQueueNow,
  claimedAt,
  claimQueueHead,
  dropQueuedMessage,
  pauseAgentQueue,
  type QueuedLine,
  type QueuedMessageRow,
  refuseQueuedMessage,
} from "@repo/database/models/agent-queue-store";
import { type Agent, readAgentOfConversation } from "@repo/database/models/agent-store";
import { latestTurnsOfReached } from "@repo/database/models/message-reads";
import { type SettledAgentTurn, senderNameOf, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { type AgentQueue, QUEUE_PAUSE, type QueuePause } from "@repo/features/agent-queue-wire";
import { agentAtWorkPastBoot } from "@repo/features/agent-status";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { MESSAGE_CHANNEL, TURN_STATUS } from "@repo/wire";
import { Clock, DateTime, Effect, Option } from "effect";
import { recordServerEvent, SERVER_EVENT } from "../../events/server-events.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { handedForOf } from "../agent-reach.js";
import { CARRY_ON_OUTCOME, carriedOn, decidedCarryOn } from "./carry-on.js";
import { MANAGER_INTRO_KEY } from "./manager-intro.js";
import { type QueueSessions, routedSessions } from "./runtime-sessions.js";
import { statusOfStanding } from "./status.js";
import { STEER_DELIVERY, steerAgentWritten } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

function from(line: QueuedLine | undefined): { readonly name: string } | undefined {
  if (line?.sender.kind === MESSAGE_SENDER.APP) return { name: PRODUCT_NAME };
  const name = senderNameOf(line?.sender);

  return name === null ? undefined : { name };
}

export function wireQueue(read: AgentQueueRead, now: Date): AgentQueue {
  const queued = read.messages.filter(
    (message) => !claimedAt(message, now) && message.sendKey !== MANAGER_INTRO_KEY,
  );

  return {
    messages: queued.map((message) => {
      const sentAs = from(message.line);

      return {
        id: message.id,
        text: message.text,
        queuedBy: message.userId,
        ...(sentAs === undefined ? undefined : { from: sentAs }),
        ...(message.sendKey === undefined ? undefined : { sendKey: message.sendKey }),
        ...(message.editing ? { editing: true as const } : undefined),
        ...(message.attachments.length === 0
          ? undefined
          : {
              files: message.attachments.map((file) => ({
                name: file.name,
                mediaType: file.mediaType,
                id: file.id,
              })),
            }),
      };
    }),
    ...(read.paused === undefined || queued.length === 0
      ? undefined
      : {
          paused: {
            because: read.paused.because,
            ...(read.paused.refusal === undefined ? undefined : { refusal: read.paused.refusal }),
          },
        }),
    revision: read.revision,
  };
}

export function queueOnPage(agentId: string) {
  return Effect.gen(function* () {
    const read = yield* agentQueueNow(agentId);

    return wireQueue(read, yield* DateTime.nowAsDate);
  });
}

const atWork = Effect.fn("web/queueAtWork")(function* (agent: Agent) {
  const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(agent.conversationId);
  const boot = Option.getOrUndefined(yield* agentBootOf(agent.id))?.phase;

  const status = statusOfStanding(agent, { turn, boot }, yield* Clock.currentTimeMillis);

  return agentAtWorkPastBoot(status, boot);
});

export const sendQueued = Effect.fn("web/sendQueued")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
  message: QueuedMessageRow,
) {
  const handedFor = yield* hostedStoreOrUnavailable(handedForOf(agent, message.line?.sender));
  const agentSessions = yield* sessionsFor(message.userId);

  const { sent } = yield* steerAgentWritten(
    agentSessions,
    storeWriter({ tools: CODER_TOOL_SET }),
    message.userId,
    agent,
    {
      text: message.text,
      clientKey: message.sendKey ?? message.id,
      ...(message.attachments.length === 0
        ? undefined
        : {
            attachments: message.attachments.map(({ name, mediaType, data }) => ({
              name,
              mediaType,
              data,
            })),
          }),
      sender: message.line?.sender ?? { kind: MESSAGE_SENDER.MEMBER, userId: message.userId },
      ...(message.line?.metadata === undefined ? undefined : { metadata: message.line.metadata }),
      ...(message.line?.serverWords === undefined
        ? undefined
        : { serverWords: message.line.serverWords }),
      ...(message.line?.mentionWords === undefined
        ? undefined
        : { mentionWords: message.line.mentionWords }),
      ...(message.line?.adopts === undefined ? undefined : { adopts: message.line.adopts }),
      ...(message.line?.chat === undefined ? undefined : { chat: message.line.chat }),
      ...(Option.isSome(handedFor) ? { handedFor: handedFor.value } : undefined),
    },
    STEER_DELIVERY.NOW,
  );

  const handedOff = yield* agentBootHandedOff(agent.id, yield* DateTime.nowAsDate).pipe(
    Effect.as(true),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning("agent-queue: a first launch's hand-off did not end", cause),
        false,
      ),
    ),
  );

  const members =
    message.line === undefined ||
    (message.line.sender.kind === MESSAGE_SENDER.MEMBER &&
      message.line.metadata?.channel !== MESSAGE_CHANNEL.START);

  if (sent !== undefined && members) {
    yield* recordServerEvent(
      SERVER_EVENT.MESSAGE_SEND,
      { userId: message.userId, workspaceId: agent.organizationId },
      {
        runtime: sent.runtime,
        machine: agent.machine ?? AGENT_MACHINE.VERCEL,
        agent_kind: agent.kind,
        turn_running: sent.turnRunning,
        queued: true,
      },
    );
  }

  if (!handedOff) return;
  yield* dropQueuedMessage(agent.id, message).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("agent-queue: a sent message's drop failed", cause),
    ),
  );
});

export const claimNext = Effect.fn("web/claimNextQueued")(function* (agent: Agent) {
  const step = Effect.gen(function* () {
    if (yield* hostedStoreOrUnavailable(atWork(agent))) return Option.none<QueuedMessageRow>();

    return yield* hostedStoreOrUnavailable(claimQueueHead(agent.id));
  });

  return yield* step.pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning("agent-queue: a claim failed", cause),
        Option.none<QueuedMessageRow>(),
      ),
    ),
  );
});

export const sendClaimed = Effect.fn("web/sendClaimedQueued")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
  message: QueuedMessageRow,
) {
  yield* sendQueued(sessionsFor, agent, message).pipe(
    Effect.catch((refusal: HostedRefusal) =>
      hostedStoreOrUnavailable(refuseQueuedMessage(agent.id, message, refusal.error)),
    ),
    Effect.catchCause((cause) => Effect.logWarning("agent-queue: a hand-off failed", cause)),
  );
});

const handOnQueue = Effect.fn("web/handOnQueue")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
) {
  const claimed = yield* claimNext(agent);

  if (Option.isSome(claimed)) yield* sendClaimed(sessionsFor, agent, claimed.value);
});

export const queueAtTouch = Effect.fn("web/queueAtTouch")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
) {
  const queue = yield* agentQueueNow(agent.id).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("agent-queue: a queue read failed", cause), undefined),
    ),
  );

  if (queue === undefined || queue.paused !== undefined) return;
  const [head] = queue.messages;

  if (head === undefined || head.editing) return;
  const now = yield* DateTime.nowAsDate;

  if (queue.messages.some((message) => claimedAt(message, now))) return;
  yield* handOnQueue(sessionsFor, agent);
});

export const queueAtTurnEnd = Effect.fn("web/queueAtTurnEnd")(function* (
  sessionsFor: QueueSessions,
  ended: Agent,
  pendingSwitch?: PendingSwitchStep,
) {
  yield* endAgentBoot(ended.id).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("agent-queue: a first launch's boot was not ended", cause),
    ),
  );

  const agent = pendingSwitch === undefined ? ended : yield* pendingSwitch(ended);

  const turns = yield* latestTurnsOfReached([agent.conversationId]).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("agent-queue: a turn read failed", cause), undefined),
    ),
  );

  const turn = turns?.get(agent.conversationId);
  const because = PAUSE_OF_TURN.get(turn?.status ?? "");

  if (because !== undefined) {
    const decided = yield* decidedCarryOn(agent, turn).pipe(
      Effect.catchCause((cause) =>
        Effect.as(Effect.logWarning("agent-queue: a carry-on was not decided", cause), undefined),
      ),
    );

    if (decided?.outcome === CARRY_ON_OUTCOME.RESUME && turn !== undefined) {
      if (yield* carriedOn(sessionsFor, agent, turn.id, decided.reason)) return;
    }

    if (decided?.outcome === CARRY_ON_OUTCOME.QUEUE_NEXT) {
      return yield* handOnQueue(sessionsFor, agent);
    }

    if (decided?.outcome === CARRY_ON_OUTCOME.AWAIT_HOST) return;

    return yield* Effect.asVoid(pauseAgentQueue(agent.id, because)).pipe(
      Effect.catchCause((cause) => Effect.logWarning("agent-queue: a pause failed", cause)),
    );
  }

  yield* handOnQueue(sessionsFor, agent);
});

export type PendingSwitchStep = (agent: Agent) => Effect.Effect<Agent, never, DatabaseServices>;

const PAUSE_OF_TURN: ReadonlyMap<string, QueuePause> = new Map([
  [TURN_STATUS.FAILED, QUEUE_PAUSE.TURN_FAILED],
]);

export const queueAfterSettle = Effect.fn("web/queueAfterSettle")(function* (
  turn: Pick<SettledAgentTurn, "userId" | "conversationId" | "switchPending">,
  pendingSwitch: PendingSwitchStep,
) {
  const agent = yield* readAgentOfConversation(turn.userId, turn.conversationId).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("agent-queue: an agent read failed", cause), Option.none()),
    ),
  );

  const step = turn.switchPending === true ? pendingSwitch : undefined;

  if (Option.isSome(agent)) yield* queueAtTurnEnd(routedSessions, agent.value, step);
});
