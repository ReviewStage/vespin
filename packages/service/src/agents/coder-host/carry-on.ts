import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { carryOnsUnanswered } from "@repo/database/models/agent-carry-ons";
import { agentQueueNow, pauseAgentQueue } from "@repo/database/models/agent-queue-store";
import {
  type Agent,
  type AgentLatestTurn,
  latestTurnsOf,
  readAgent,
} from "@repo/database/models/agent-store";
import { liveDeviceAgents } from "@repo/database/models/device-agent-store";
import { devicesNamed } from "@repo/database/models/device-store";
import { turnsBefore } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { cutOffTurnLines, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { AGENT_FAILURE, AGENT_KIND, AGENT_MACHINE, DEVICE_LEASE } from "@repo/features/agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { CARRY_ON_REASON, type CarryOnLineMetadata, type CarryOnReason } from "@repo/wire";
import { Clock, Duration, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { MESSAGE_CHANNEL, TURN_FAILURE, TURN_STATUS } from "../../core.js";
import type { GitHubApp } from "../../github/github-app.js";
import { afterResponse } from "../../http/after-response.js";
import { hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { runsInSandbox, type SandboxedAgent } from "../machine/in-sandbox.js";
import { SESSION_RESET_OUTCOME } from "../sessions/agent-sessions.js";
import { agentLogIds } from "./agent-log.js";
import type { QueueSessions } from "./runtime-sessions.js";
import { agentFailureOf, hostLostOf, hostVmLapsedOf, launchStoppedBareOf } from "./status.js";
import { resendLostLines, STEER_DELIVERY, steerAgentWritten } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

export type CarryOnServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | SandboxRegistry;

export const CARRY_ON = {
  WINDOW: Duration.hours(1),
  LIMIT: 3,
} as const;

export const REDELIVERY = {
  LIMIT: 2,
} as const;

export const REDELIVERED = {
  SENT: "sent",
  NOTHING_LEFT: "nothing_left",
  REFUSED: "refused",
} as const;

type Redelivered = (typeof REDELIVERED)[keyof typeof REDELIVERED];

export const CARRY_ON_OUTCOME = {
  RESUME: "resume",
  QUEUE_NEXT: "queue_next",
  AWAIT_HOST: "await_host",
  REDELIVER: "redeliver",
  NONE: "none",
} as const;

export type CarryOnDecision =
  | {
      readonly outcome: typeof CARRY_ON_OUTCOME.RESUME;
      readonly reason: CarryOnReason;
      readonly freshSandbox?: true;
    }
  | { readonly outcome: typeof CARRY_ON_OUTCOME.QUEUE_NEXT }
  | { readonly outcome: typeof CARRY_ON_OUTCOME.AWAIT_HOST }
  | { readonly outcome: typeof CARRY_ON_OUTCOME.REDELIVER }
  | { readonly outcome: typeof CARRY_ON_OUTCOME.NONE };

type CarryOnTurn = Pick<
  AgentLatestTurn,
  "status" | "failure" | "failureDetail" | "startedAt" | "settledAt"
>;

type CarryOnAgent = SandboxedAgent & Pick<Agent, "kind">;

interface CarryOnInput {
  readonly agent: CarryOnAgent & Pick<Agent, "archivedAt">;
  readonly turn: CarryOnTurn | undefined;
  readonly unanswered: number;
  readonly queued: boolean;
  readonly hostAway?: boolean | undefined;
  readonly now: number;
}

const PROMPT_LEAD = `From ${PRODUCT_NAME}:`;

const CUT_OFF_WORDS = {
  [CARRY_ON_REASON.HOST_RESTART]:
    "the host on the Mac it ran on stopped before the turn ended, and is back now",
  [CARRY_ON_REASON.RUNNER_LOST]: "your run stopped answering before the turn ended",
  [CARRY_ON_REASON.CONNECTION_LOST]:
    "the connection to the model's provider was lost, and is back now",
} as const satisfies Record<CarryOnReason, string>;

const SANDBOX_REPLACED_WORDS =
  "If your sandbox expired meanwhile, you are on a fresh one: files you had not pushed to your branch were lost with the old one, " +
  "so rebuild what your branch lacks before you go on. ";

export function carryOnKey(turnId: string, occurrence?: number): string {
  return JSON.stringify(
    occurrence === undefined
      ? [MESSAGE_CHANNEL.CARRY_ON, turnId]
      : [MESSAGE_CHANNEL.CARRY_ON, turnId, occurrence],
  );
}

function carryOnLine(reason: CarryOnReason): CarryOnLineMetadata {
  return { channel: MESSAGE_CHANNEL.CARRY_ON, reason };
}

function carryOnPrompt(reason: CarryOnReason, sentMeanwhile: boolean): string {
  return (
    `${PROMPT_LEAD} your previous turn was interrupted before it ended: ${CUT_OFF_WORDS[reason]}. ` +
    (sentMeanwhile
      ? "Messages sent to you during it never reached you, and follow this one: read and answer each. "
      : "Nothing was sent to you meanwhile. ") +
    "Whatever that turn had under way may be half done: " +
    "check the state of your work first, your files, your branch, and any command or background task it had running, " +
    "then carry on from where it stopped. " +
    (reason === CARRY_ON_REASON.RUNNER_LOST ? SANDBOX_REPLACED_WORDS : "") +
    "If it had finished, say so and end your turn."
  );
}

function managerDiskFull(agent: CarryOnAgent, turn: CarryOnTurn | undefined): boolean {
  return (
    agent.kind === AGENT_KIND.MANAGER &&
    runsInSandbox(agent) &&
    agentFailureOf(turn) === AGENT_FAILURE.DISK_FULL
  );
}

function cutOffReasonOf(
  agent: CarryOnAgent,
  turn: CarryOnTurn | undefined,
): CarryOnReason | undefined {
  if (turn?.status !== TURN_STATUS.FAILED) return undefined;

  if (agentFailureOf(turn) === AGENT_FAILURE.DISK_FULL) {
    return managerDiskFull(agent, turn) ? CARRY_ON_REASON.RUNNER_LOST : undefined;
  }

  if (turn.failure === TURN_FAILURE.RUNNER_LOST || turn.failure === TURN_FAILURE.NO_PROGRESS) {
    return runsInSandbox(agent) ? CARRY_ON_REASON.RUNNER_LOST : CARRY_ON_REASON.HOST_RESTART;
  }

  return hostLostOf(turn) === undefined && !hostVmLapsedOf(turn)
    ? undefined
    : CARRY_ON_REASON.HOST_RESTART;
}

function failedUnstarted(turn: Pick<CarryOnTurn, "status" | "failure" | "startedAt">): boolean {
  return (
    turn.status === TURN_STATUS.FAILED &&
    turn.startedAt === null &&
    (turn.failure === TURN_FAILURE.RUNNER_LOST || turn.failure === TURN_FAILURE.MODEL)
  );
}

function stoppedBeforeStart(turn: CarryOnTurn): boolean {
  return (
    failedUnstarted(turn) &&
    (turn.failure === TURN_FAILURE.RUNNER_LOST || launchStoppedBareOf(turn)) &&
    agentFailureOf(turn) !== AGENT_FAILURE.DISK_FULL
  );
}

function recoverable(agent: CarryOnAgent, turn: CarryOnTurn): boolean {
  return cutOffReasonOf(agent, turn) !== undefined || stoppedBeforeStart(turn);
}

function hostDroppedOf(turn: CarryOnTurn): boolean {
  return hostLostOf(turn) !== undefined || hostVmLapsedOf(turn);
}

function withinWindow(turn: CarryOnTurn, now: number): boolean {
  const settledAt = turn.settledAt?.getTime() ?? now;

  return now - settledAt <= Duration.toMillis(CARRY_ON.WINDOW);
}

function redeliveryDecision(input: {
  readonly agent: Pick<Agent, "archivedAt">;
  readonly turn: CarryOnTurn;
  readonly unstartedInARow: number;
  readonly hostAway: boolean;
  readonly now: number;
}): CarryOnDecision {
  if (input.agent.archivedAt !== null) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (input.unstartedInARow > REDELIVERY.LIMIT) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (!withinWindow(input.turn, input.now)) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (input.hostAway) return { outcome: CARRY_ON_OUTCOME.AWAIT_HOST };

  return { outcome: CARRY_ON_OUTCOME.REDELIVER };
}

function carryOnDecision(input: CarryOnInput): CarryOnDecision {
  const { agent, turn } = input;
  const reason = cutOffReasonOf(agent, turn);

  if (reason === undefined || turn === undefined) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (agent.archivedAt !== null) return { outcome: CARRY_ON_OUTCOME.NONE };
  const freshSandbox = managerDiskFull(agent, turn);

  if (turn.startedAt === null && !freshSandbox) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (freshSandbox && input.unanswered > 0) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (input.unanswered >= CARRY_ON.LIMIT) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (!withinWindow(turn, input.now)) return { outcome: CARRY_ON_OUTCOME.NONE };

  if (input.hostAway === true) return { outcome: CARRY_ON_OUTCOME.AWAIT_HOST };

  if (freshSandbox) return { outcome: CARRY_ON_OUTCOME.RESUME, reason, freshSandbox: true };

  if (input.queued) return { outcome: CARRY_ON_OUTCOME.QUEUE_NEXT };

  return { outcome: CARRY_ON_OUTCOME.RESUME, reason };
}

export const decidedCarryOn = /* @__PURE__ */ Effect.fn("web/decidedCarryOn")(function* (
  agent: Agent,
  turn: AgentLatestTurn | undefined,
) {
  const now = yield* Clock.currentTimeMillis;

  if (turn === undefined || !recoverable(agent, turn)) {
    return carryOnDecision({ agent, turn, unanswered: 0, queued: false, now });
  }

  const hostAway =
    agent.machine === AGENT_MACHINE.DEVICE && agent.deviceId != null
      ? yield* deviceAway(
          agent.userId,
          agent.deviceId,
          hostDroppedOf(turn) ? (turn.settledAt ?? undefined) : undefined,
        )
      : false;

  if (stoppedBeforeStart(turn)) {
    const recent = yield* turnsBefore(
      agent.userId,
      agent.conversationId,
      REDELIVERY.LIMIT + 1,
      undefined,
    );

    const newestFirst = [...recent.turns].reverse();
    const started = newestFirst.findIndex((each) => !failedUnstarted(each));

    return redeliveryDecision({
      agent,
      turn,
      unstartedInARow: started === -1 ? newestFirst.length : started,
      hostAway,
      now,
    });
  }

  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const unanswered = yield* carryOnsUnanswered(target);
  const queue = yield* agentQueueNow(agent.id);

  return carryOnDecision({
    agent,
    turn,
    unanswered,
    queued: queue.messages.length > 0,
    hostAway,
    now,
  });
});

export const carriedOn = /* @__PURE__ */ Effect.fn("web/carriedOn")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
  turnId: string,
  reason: CarryOnReason,
  occurrence?: number,
  freshSandbox?: boolean,
) {
  return yield* Effect.gen(function* () {
    const agentSessions = yield* sessionsFor(agent.userId);
    const target = { userId: agent.userId, conversationId: agent.conversationId };

    if (freshSandbox === true) {
      const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

      if (sessionId !== undefined) {
        const reset = yield* agentSessions
          .reset(sessionId)
          .pipe(
            Effect.catchTag("SessionUnreachable", () =>
              Effect.succeed({ outcome: SESSION_RESET_OUTCOME.FAILED, status: 503 } as const),
            ),
          );

        if (
          reset.outcome !== SESSION_RESET_OUTCOME.RESET &&
          reset.outcome !== SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION
        ) {
          yield* Effect.logWarning(
            `a full-disk sandbox was not discarded before carry-on: ${reset.outcome}`,
          ).pipe(Effect.annotateLogs({ turnId, reason }));

          return false;
        }
      }
    }

    const writer = storeWriter({ tools: CODER_TOOL_SET });
    const meanwhile = yield* hostedStoreOrUnavailable(cutOffTurnLines(target, turnId));
    yield* steerAgentWritten(
      agentSessions,
      writer,
      agent.userId,
      agent,
      {
        text: carryOnPrompt(reason, meanwhile.length > 0),
        clientKey: carryOnKey(turnId, occurrence),
        sender: { kind: MESSAGE_SENDER.APP },
        metadata: carryOnLine(reason),
      },
      STEER_DELIVERY.NOW,
    );

    if (meanwhile.length > 0) {
      yield* resendLostLines(agentSessions, writer, agent.userId, agent, turnId).pipe(
        Effect.catch((refusal) =>
          Effect.logWarning(`a cut-off turn's lines were not handed on: ${refusal.error}`),
        ),
        Effect.annotateLogs({ turnId, reason }),
      );
    }

    yield* Effect.logInfo("a cut-off turn was carried on").pipe(
      Effect.annotateLogs({ turnId, reason, handedOn: meanwhile.length }),
    );

    return true;
  }).pipe(
    Effect.catch((refusal) =>
      Effect.as(
        Effect.logWarning(`a cut-off turn was not carried on: ${refusal.error}`).pipe(
          Effect.annotateLogs({ turnId, reason }),
        ),
        false,
      ),
    ),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`a cut-off turn was not carried on: ${causeKind(cause)}`).pipe(
          Effect.annotateLogs({ turnId, reason }),
        ),
        false,
      ),
    ),
    Effect.annotateLogs(agentLogIds(agent)),
  );
});

export const redelivered = /* @__PURE__ */ Effect.fn("web/redelivered")(function* (
  sessionsFor: QueueSessions,
  agent: Agent,
  turnId: string,
): Effect.fn.Return<Redelivered, never, CarryOnServices> {
  return yield* Effect.gen(function* () {
    const agentSessions = yield* sessionsFor(agent.userId);
    const writer = storeWriter({ tools: CODER_TOOL_SET });
    const taken = yield* resendLostLines(agentSessions, writer, agent.userId, agent, turnId);

    yield* Effect.logInfo("an unstarted launch was delivered again").pipe(
      Effect.annotateLogs({ turnId, handedOn: taken.length }),
    );

    return taken.length > 0 ? REDELIVERED.SENT : REDELIVERED.NOTHING_LEFT;
  }).pipe(
    Effect.catch((refusal) =>
      Effect.as(
        Effect.logWarning(`an unstarted launch was not delivered again: ${refusal.error}`).pipe(
          Effect.annotateLogs({ turnId }),
        ),
        REDELIVERED.REFUSED,
      ),
    ),
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`an unstarted launch was not delivered again: ${causeKind(cause)}`).pipe(
          Effect.annotateLogs({ turnId }),
        ),
        REDELIVERED.REFUSED,
      ),
    ),
    Effect.annotateLogs(agentLogIds(agent)),
  );
});

export type QueueHandOn = (agent: Agent) => Effect.Effect<void, never, CarryOnServices>;

const agentCarriedOnReturn = (
  sessionsFor: QueueSessions,
  userId: string,
  agentId: string,
  handOn: QueueHandOn,
) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return false;
    const { conversationId } = agent.value;
    const turn = (yield* latestTurnsOf(userId, [conversationId])).get(conversationId);

    if (turn === undefined || !recoverable(agent.value, turn)) return false;
    const decided = yield* decidedCarryOn(agent.value, turn);

    if (decided.outcome === CARRY_ON_OUTCOME.QUEUE_NEXT) {
      yield* handOn(agent.value);

      return false;
    }

    if (decided.outcome === CARRY_ON_OUTCOME.AWAIT_HOST) return false;

    if (decided.outcome === CARRY_ON_OUTCOME.REDELIVER) {
      const went = yield* redelivered(sessionsFor, agent.value, turn.id);

      if (went === REDELIVERED.SENT) return true;

      if (went === REDELIVERED.NOTHING_LEFT) {
        yield* handOn(agent.value);

        return false;
      }
    }

    if (
      decided.outcome === CARRY_ON_OUTCOME.RESUME &&
      (yield* carriedOn(
        sessionsFor,
        agent.value,
        turn.id,
        decided.reason,
        undefined,
        decided.freshSandbox,
      ))
    ) {
      return true;
    }

    yield* pauseAgentQueue(agent.value.id, QUEUE_PAUSE.TURN_FAILED);

    return false;
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`a returned Mac's agent was not carried on: ${causeKind(cause)}`).pipe(
          Effect.annotateLogs({ agentId }),
        ),
        false,
      ),
    ),
  );

const carryOnHostReturned = /* @__PURE__ */ Effect.fn("web/carryOnHostReturned")(function* (
  sessionsFor: QueueSessions,
  userId: string,
  deviceId: string,
  handOn: QueueHandOn,
) {
  const agentIds = yield* liveDeviceAgents(userId, deviceId);
  let went = 0;

  for (const agentId of agentIds) {
    if (yield* agentCarriedOnReturn(sessionsFor, userId, agentId, handOn)) went += 1;
  }

  return went;
});

const deviceAway = (userId: string, deviceId: string, droppedAt?: Date) =>
  Effect.gen(function* () {
    const device = (yield* devicesNamed([deviceId])).get(deviceId);

    if (device === undefined || device.userId !== userId) return false;
    const now = yield* Clock.currentTimeMillis;

    if (droppedAt !== undefined && device.lastSeenAt <= droppedAt) return true;

    return device.lastSeenAt.getTime() < now - DEVICE_LEASE.MS;
  });

export function hostWriteCarriedOn<A, E, R>(
  sessionsFor: QueueSessions,
  userId: string,
  deviceId: string,
  handOn: QueueHandOn,
  write: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | StoreFailure, R | CarryOnServices> {
  return Effect.gen(function* () {
    const away = yield* deviceAway(userId, deviceId);
    const answer = yield* write;

    if (away) {
      yield* afterResponse(
        "a returned Mac's carry-ons",
        Effect.asVoid(carryOnHostReturned(sessionsFor, userId, deviceId, handOn)),
      );
    }

    return answer;
  });
}
