import type { DatabaseServices } from "@repo/database/core/query";
import {
  agentBootHandedOff,
  agentBootOf,
  agentBootReady,
  endAgentBoot,
} from "@repo/database/models/agent-boot-store";
import { forksAtWork, isFork, longestWaitingFork } from "@repo/database/models/agent-forks";
import {
  agentQueueNow,
  claimedAt,
  claimQueueHead,
  dropQueuedMessage,
  pauseAgentQueue,
  type QueuedMessageRow,
  refuseQueuedMessage,
} from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent, readAgentOfConversation } from "@repo/database/models/agent-store";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import { latestTurnOfReached } from "@repo/database/models/message-reads";
import type { WaitedTurn } from "@repo/database/models/turn-state";
import { type SettledAgentTurn, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { QUEUE_PAUSE, type QueuePause } from "@repo/features/agent-queue-wire";
import { agentAtWorkPastBoot } from "@repo/features/agent-status";
import { AGENT_FAILURE, AGENT_MACHINE } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import {
  DEFAULT_SANDBOX_PROVIDER,
  MESSAGE_CHANNEL,
  type SandboxProviderKey,
  TURN_STATUS,
} from "@repo/wire";
import { Cause, Clock, Data, DateTime, Effect, ErrorReporter, Option } from "effect";
import type { HttpClient } from "effect/http";
import { recordServerEvent, SERVER_EVENT } from "../../events/server-events.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { SlackBot } from "../../slack/slack-bot.js";
import { postChatReplyToSlack } from "../../slack/slack-chat-mirror.js";
import { handedForOf } from "../agent-reach.js";
import { runsInCloudSandbox } from "../machine/in-sandbox.js";
import { agentLogIds } from "./agent-log.js";
import { CODER } from "./bounds.js";
import {
  CARRY_ON_OUTCOME,
  carriedOn,
  decidedCarryOn,
  REDELIVERED,
  redelivered,
} from "./carry-on.js";
import { type QueueSessions, routedSessions } from "./runtime-sessions.js";
import { agentFailureOf, statusOfStanding } from "./status.js";
import { STEER_DELIVERY, STEER_OUTCOME, steerAgentWritten, waitedTurnsResumed } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

class CloudSandboxDiskFull extends Data.TaggedError("CloudSandboxDiskFull")<{
  readonly agentId: string;
  readonly conversationId: string;
  readonly turnId: string;
  readonly agentKind: Agent["kind"];
  readonly sandboxProvider: SandboxProviderKey;
  readonly failure: string;
}> {
  override get message(): string {
    return "a cloud sandbox ran out of disk space and was not recovered";
  }

  override get [ErrorReporter.attributes]() {
    return {
      agentId: this.agentId,
      conversationId: this.conversationId,
      turnId: this.turnId,
      agentKind: this.agentKind,
      sandboxProvider: this.sandboxProvider,
      failure: this.failure,
      reason: this._tag,
    };
  }
}

function handedOfQueued(file: QueuedMessageRow["attachments"][number]): HandedFile {
  const { name, mediaType, data, kept, stored } = file;

  return {
    name,
    mediaType,
    data,
    ...(kept === undefined || stored === undefined ? undefined : { kept, stored }),
  };
}

const atWork = Effect.fn("web/queueAtWork")(function* (agent: Agent) {
  const turn = yield* latestTurnOfReached(agent.conversationId);
  const boot = Option.getOrUndefined(yield* agentBootOf(agent.id))?.phase;

  const status = statusOfStanding(agent, { turn, boot }, yield* Clock.currentTimeMillis);

  return agentAtWorkPastBoot(status, boot);
});

const queuedReplyOnSlack = Effect.fnUntraced(function* (agent: Agent, message: QueuedMessageRow) {
  const { chat, metadata } = message.line ?? {};

  if (chat === undefined || chat.threadRoot === null || chat.inboxMessageId !== undefined) return;

  if (metadata?.channel === MESSAGE_CHANNEL.SLACK) return;

  const slack = yield* Effect.serviceOption(SlackBot);

  if (Option.isNone(slack)) return;

  yield* postChatReplyToSlack(agent, chat.threadRoot, chat.text ?? message.text, {
    memberId: message.userId,
    messageId: chat.id,
    attachments: message.attachments,
  }).pipe(Effect.provideService(SlackBot, slack.value));
});

export const sendQueued = Effect.fn("web/sendQueued")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
  message: QueuedMessageRow,
) {
  const handedFor = yield* hostedStoreOrUnavailable(handedForOf(agent, message.line?.sender));
  const agentSessions = yield* sessionsFor(message.userId);

  const { sent, outcome } = yield* steerAgentWritten(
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
            attachments: message.attachments.map(handedOfQueued),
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
      ...(message.line?.waitsOutLimit === undefined
        ? undefined
        : { waitsOutLimit: message.line.waitsOutLimit }),
      ...(message.line?.failsAtOpenLimit === undefined
        ? undefined
        : { failsAtOpenLimit: message.line.failsAtOpenLimit }),
      ...(message.line?.chat === undefined ? undefined : { chat: message.line.chat }),
      ...(Option.isSome(handedFor) ? { handedFor: handedFor.value } : undefined),
    },
    STEER_DELIVERY.NOW,
  );

  const handedOff = yield* agentBootHandedOff(agent.id, yield* DateTime.nowAsDate, message.id).pipe(
    Effect.map(Option.some),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning("agent-queue: a first launch's hand-off did not end", cause),
        Option.none<boolean>(),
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

  if (Option.isNone(handedOff)) return outcome;
  yield* dropQueuedMessage(agent.id, message).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("agent-queue: a sent message's drop failed", cause),
    ),
  );

  if (outcome === STEER_OUTCOME.SENT) yield* queuedReplyOnSlack(agent, message);

  if (handedOff.value) yield* handOnBootHeld(sessionsFor, agent);

  return outcome;
});

const handOnBootHeld = (
  sessionsFor: QueueSessions,
  agent: Agent,
): Effect.Effect<void, never, DatabaseServices | HttpClient.HttpClient | SandboxRegistry> =>
  Effect.gen(function* () {
    const claimed = yield* hostedStoreOrUnavailable(claimQueueHead(agent.id)).pipe(
      Effect.catchCause((cause) =>
        Effect.as(
          Effect.logWarning("agent-queue: a line held while booting was not claimed", cause),
          Option.none<QueuedMessageRow>(),
        ),
      ),
    );

    const sent = Option.isSome(claimed) && (yield* sendClaimed(sessionsFor, agent, claimed.value));

    if (sent) return;
    yield* agentBootReady(agent.id, yield* DateTime.nowAsDate).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("agent-queue: a first launch's hand-off did not end", cause),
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
  return yield* sendQueued(sessionsFor, agent, message).pipe(
    Effect.as(true),
    Effect.catch((refusal: HostedRefusal) =>
      Effect.as(
        hostedStoreOrUnavailable(refuseQueuedMessage(agent.id, message, refusal.error)),
        false,
      ),
    ),
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("agent-queue: a hand-off failed", cause), false),
    ),
  );
});

const handOnQueue = Effect.fn("web/handOnQueue")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
) {
  const claimed = yield* claimNext(agent);

  if (Option.isSome(claimed)) yield* sendClaimed(sessionsFor, agent, claimed.value);
});

export const resumedWithQueue = (agent: Agent) =>
  Effect.fnUntraced(function* (released: readonly WaitedTurn[]) {
    yield* waitedTurnsResumed(released);
    const now = yield* readAgent(agent.userId, agent.id);

    if (Option.isNone(now)) return;
    const claimed = yield* claimQueueHead(agent.id);

    if (Option.isSome(claimed)) yield* sendClaimed(routedSessions, now.value, claimed.value);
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

  const turn = yield* latestTurnOfReached(agent.conversationId).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("agent-queue: a turn read failed", cause), undefined),
    ),
  );

  const because = PAUSE_OF_TURN.get(turn?.status ?? "");

  if (because !== undefined) {
    const decided = yield* decidedCarryOn(agent, turn).pipe(
      Effect.catchCause((cause) =>
        Effect.as(Effect.logWarning("agent-queue: a carry-on was not decided", cause), undefined),
      ),
    );

    if (decided?.outcome === CARRY_ON_OUTCOME.RESUME && turn !== undefined) {
      if (
        yield* carriedOn(
          sessionsFor,
          agent,
          turn.id,
          decided.reason,
          undefined,
          decided.freshSandbox,
        )
      ) {
        return;
      }
    }

    if (decided?.outcome === CARRY_ON_OUTCOME.REDELIVER && turn !== undefined) {
      const went = yield* redelivered(sessionsFor, agent, turn.id);

      if (went === REDELIVERED.SENT) return;

      if (went === REDELIVERED.NOTHING_LEFT) return yield* handOnQueue(sessionsFor, agent);
    }

    if (decided?.outcome === CARRY_ON_OUTCOME.QUEUE_NEXT) {
      return yield* handOnQueue(sessionsFor, agent);
    }

    if (decided?.outcome === CARRY_ON_OUTCOME.AWAIT_HOST) return;

    if (
      turn !== undefined &&
      runsInCloudSandbox(agent) &&
      agentFailureOf(turn) === AGENT_FAILURE.DISK_FULL
    ) {
      const report = new CloudSandboxDiskFull({
        agentId: agent.id,
        conversationId: agent.conversationId,
        turnId: turn.id,
        agentKind: agent.kind,
        sandboxProvider: agent.sandboxProvider ?? DEFAULT_SANDBOX_PROVIDER,
        failure: AGENT_FAILURE.DISK_FULL,
      });

      yield* Effect.logError(
        "agent-queue: an unrecovered cloud sandbox ran out of disk space",
      ).pipe(
        Effect.annotateLogs({
          ...agentLogIds(agent),
          turnId: turn.id,
          failure: AGENT_FAILURE.DISK_FULL,
          agentKind: agent.kind,
          sandboxProvider: report.sandboxProvider,
        }),
      );
      yield* ErrorReporter.report(Cause.fail(report));
    }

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

const nextForkHandedOn = Effect.fnUntraced(function* (
  settled: Agent & { readonly forkOf: string },
) {
  if ((yield* forksAtWork(settled)).size >= CODER.FORKS_AT_ONCE) return false;
  const waiting = yield* longestWaitingFork(settled);

  if (Option.isSome(waiting)) yield* handOnQueue(routedSessions, waiting.value);

  return Option.isSome(waiting);
});

const waitingForksHandedOn = (settled: Agent & { readonly forkOf: string }) =>
  nextForkHandedOn(settled).pipe(
    Effect.repeat({ while: (handedOn) => handedOn, times: CODER.FORKS_AT_ONCE }),
    Effect.withSpan("web/waitingForksHandedOn"),
  );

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

  if (Option.isNone(agent)) return;
  yield* queueAtTurnEnd(routedSessions, agent.value, step);

  if (!isFork(agent.value)) return;
  yield* waitingForksHandedOn(agent.value).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("agent-queue: a waiting fork was not handed on", cause),
    ),
  );
});
