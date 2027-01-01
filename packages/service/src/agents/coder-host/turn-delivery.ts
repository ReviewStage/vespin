import type { DatabaseServices } from "@repo/database/core/query";
import { runAsSystem } from "@repo/database/core/scoped-db";
import {
  queuedTurnOf,
  turnAwaitsPickup,
  turnsAwaitingRunner,
} from "@repo/database/models/turn-state";
import {
  HandOverListener,
  type QueuedAgentTurn,
  QueuedTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { causeKind, failureKind } from "@repo/runtime/effect";
import type { WireValue } from "@repo/wire";
import { send } from "@vercel/queue";
import { Cause, Clock, Context, Duration, Effect, Layer, Option, Schema } from "effect";
import { outsideTransaction } from "../../queues/in-process-delivery.js";
import { publishesToVercel } from "../../queues/publishes-to-vercel.js";
import {
  QUEUE_ACKNOWLEDGED,
  QUEUE_UNDECODABLE,
  type QueueAnswer,
  queueConsumer,
} from "../../queues/queue-consumer.js";
import { agentLogIds } from "./agent-log.js";
import { TURN_HANDOVER, turnHandedOver } from "./runtime-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

const turnMessageSchema = Schema.Struct({
  userId: Schema.String,
  conversationId: Schema.String,
  turnId: Schema.String,
  guard: Schema.optional(Schema.Boolean),
});

type TurnMessage = typeof turnMessageSchema.Type;

const decodeTurnMessage = Schema.decodeUnknownEffect(turnMessageSchema);

export const TURN_PUBLISH = {
  KEYED: "keyed",
  UNKEYED: "unkeyed",
  GUARD: "guard",
  GATHERED: "gathered",
} as const;

type TurnPublish = (typeof TURN_PUBLISH)[keyof typeof TURN_PUBLISH];

export const TURN_SENT = {
  SENT: "sent",
  UNSENT: "unsent",
} as const;

type TurnSent = (typeof TURN_SENT)[keyof typeof TURN_SENT];

export interface TurnQueueService {
  readonly publish: (
    turn: QueuedAgentTurn,
    how: TurnPublish,
  ) => Effect.Effect<TurnSent, never, DatabaseServices>;
}

function deliveredAgainAfter(again: Duration.Duration): QueueAnswer {
  return { acknowledged: false, again };
}

const consumeTurnDelivery = /* @__PURE__ */ Effect.fn("web/consumeTurnDelivery")(function* (
  message: WireValue | TurnMessage,
): Effect.fn.Return<QueueAnswer, unknown, DatabaseServices> {
  const delivered = yield* Effect.option(decodeTurnMessage(message));

  if (Option.isNone(delivered)) {
    yield* Effect.logError("an agent-turns message did not decode; it is dropped");

    return QUEUE_UNDECODABLE;
  }

  const turn = delivered.value;

  return yield* Effect.gen(function* () {
    if (!(yield* turnAwaitsPickup(turn))) return QUEUE_ACKNOWLEDGED;

    if (turn.guard === true) {
      const queue = yield* TurnQueue;
      const { userId, conversationId, turnId } = turn;
      const sent = yield* queue.publish({ userId, conversationId, turnId }, TURN_PUBLISH.KEYED);

      return sent === TURN_SENT.SENT
        ? QUEUE_ACKNOWLEDGED
        : deliveredAgainAfter(TURN_DELIVERY.FAILED_AGAIN);
    }

    const handover = yield* turnHandedOver(turn);

    if (handover === TURN_HANDOVER.BUSY) return deliveredAgainAfter(TURN_DELIVERY.BUSY_AGAIN);

    if (handover === TURN_HANDOVER.AWAITED) return deliveredAgainAfter(TURN_DELIVERY.TAKE_GRACE);

    if (handover === TURN_HANDOVER.UNREACHED) {
      yield* Effect.logWarning("a queued turn's agent was not reached, so nothing was handed over");
    }

    return QUEUE_ACKNOWLEDGED;
  }).pipe(Effect.annotateLogs({ ...agentLogIds(turn), turnId: turn.turnId }));
});

function turnMessage(turn: QueuedAgentTurn, how: TurnPublish): TurnMessage {
  const { userId, conversationId, turnId } = turn;

  return {
    userId,
    conversationId,
    turnId,
    ...(how === TURN_PUBLISH.GUARD ? { guard: true } : undefined),
  };
}

const PUBLISH_AFTER: Partial<Record<TurnPublish, Duration.Duration>> = {
  [TURN_PUBLISH.GUARD]: TURN_DELIVERY.GUARD_AFTER,
  [TURN_PUBLISH.GATHERED]: TURN_DELIVERY.GATHER_FOR,
};

function sendOptions(turn: QueuedAgentTurn, how: TurnPublish) {
  const retentionSeconds = Math.ceil(Duration.toSeconds(TURN_DELIVERY.RETENTION));

  const after = PUBLISH_AFTER[how];

  return {
    retentionSeconds,
    ...(how === TURN_PUBLISH.KEYED ? { idempotencyKey: turn.turnId } : undefined),
    ...(after === undefined ? undefined : { delaySeconds: Math.ceil(Duration.toSeconds(after)) }),
  };
}

const VERCEL_TURN_QUEUE: TurnQueueService = {
  publish: (turn, how) =>
    Effect.tryPromise(() =>
      send(TURN_DELIVERY.TOPIC, turnMessage(turn, how), sendOptions(turn, how)),
    ).pipe(
      Effect.timeoutOption(TURN_DELIVERY.PUBLISH_WAIT),
      Effect.flatMap((sent) =>
        Option.isSome(sent)
          ? Effect.succeed(TURN_SENT.SENT)
          : Effect.as(
              Effect.logWarning("a queued turn's publish outlasted its bound and was given up"),
              TURN_SENT.UNSENT,
            ),
      ),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a queued turn was not published: ${failureKind(failure)}`),
          TURN_SENT.UNSENT,
        ),
      ),
      Effect.annotateLogs({ ...agentLogIds(turn), turnId: turn.turnId }),
    ),
};

const deliveredInProcess = (
  message: TurnMessage,
  after: Duration.Duration | undefined,
  until: number,
) =>
  Effect.gen(function* () {
    if (after !== undefined) yield* Effect.sleep(after);

    while (true) {
      const answer = yield* consumeTurnDelivery(message).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.as(
                Effect.logWarning(`a queued turn's delivery will come again: ${causeKind(cause)}`),
                deliveredAgainAfter(TURN_DELIVERY.FAILED_AGAIN),
              ),
        ),
      );

      if (answer.acknowledged) return;
      yield* Effect.sleep(answer.again);

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  }).pipe(runAsSystem(TURN_DELIVERY.TOPIC));

function inProcessTurnQueue(): TurnQueueService {
  const kept = new Map<string, number>();

  return {
    publish: (turn, how) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;

        for (const [turnId, until] of kept) if (until <= now) kept.delete(turnId);

        if (how === TURN_PUBLISH.KEYED && kept.has(turn.turnId)) return TURN_SENT.SENT;
        const until = now + Duration.toMillis(TURN_DELIVERY.RETENTION);

        if (how === TURN_PUBLISH.KEYED) kept.set(turn.turnId, until);
        yield* Effect.forkDetach(
          outsideTransaction(deliveredInProcess(turnMessage(turn, how), PUBLISH_AFTER[how], until)),
        );

        return TURN_SENT.SENT;
      }),
  };
}

const unsentPickupPushed = (turn: QueuedAgentTurn) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.pushQueuedPickup(turn, Duration.toMillis(TURN_DELIVERY.UNSENT_PICKUP_WITHIN));
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`an unsent turn's pickup was not pushed: ${failureKind(failure)}`),
    ),
    Effect.annotateLogs({ ...agentLogIds(turn), turnId: turn.turnId }),
  );

export const TurnQueue = Context.Reference<TurnQueueService>("@repo/service/TurnQueue", {
  defaultValue: inProcessTurnQueue,
});

export const turnQueueFromEnvironment = Layer.effect(
  TurnQueue,
  Effect.map(publishesToVercel, (toVercel) =>
    toVercel ? VERCEL_TURN_QUEUE : inProcessTurnQueue(),
  ),
);

export const turnPublished = /* @__PURE__ */ Effect.fnUntraced(function* (
  turn: QueuedAgentTurn,
  how: TurnPublish,
) {
  const queue = yield* TurnQueue;
  const sent = yield* queue.publish(turn, how);

  if (sent === TURN_SENT.UNSENT) yield* unsentPickupPushed(turn);
});

export const queuedTurnRepublished = /* @__PURE__ */ Effect.fnUntraced(function* (target: {
  readonly userId: string;
  readonly conversationId: string;
}) {
  const queued = yield* queuedTurnOf(target.conversationId);

  if (Option.isNone(queued)) return;
  yield* turnPublished({ ...target, turnId: queued.value }, TURN_PUBLISH.UNKEYED);
});

export const queuedTurnListener = Layer.merge(
  Layer.succeed(QueuedTurnListener, {
    heard: (turn) => turnPublished(turn, TURN_PUBLISH.KEYED),
  }),
  Layer.succeed(HandOverListener, {
    starting: (turn) => turnPublished(turn, TURN_PUBLISH.GUARD),
  }),
);

export const republishQueuedTurns = /* @__PURE__ */ Effect.fn("web/republishQueuedTurns")(
  function* (now: number, queuedFor: Duration.Duration) {
    const queue = yield* TurnQueue;
    const queuedBefore = new Date(now - Duration.toMillis(queuedFor));

    const turns = yield* turnsAwaitingRunner(
      queuedBefore,
      new Date(now),
      TURN_DELIVERY.REPUBLISH_LIMIT,
    );

    yield* Effect.forEach(
      turns,
      ({ userId, conversationId, turnId }) =>
        queue.publish({ userId, conversationId, turnId }, TURN_PUBLISH.KEYED),
      { concurrency: TURN_DELIVERY.REPUBLISH_CONCURRENCY, discard: true },
    );

    return turns.length;
  },
);

export function agentTurnsHandler(
  services: Context.Context<DatabaseServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    TURN_DELIVERY.TOPIC,
    (message) =>
      consumeTurnDelivery(message).pipe(
        Effect.tapCause((cause) =>
          Effect.logWarning(`a queued turn's delivery will come again: ${causeKind(cause)}`),
        ),
      ),
    TURN_DELIVERY.FAILED_AGAIN,
  );
}
