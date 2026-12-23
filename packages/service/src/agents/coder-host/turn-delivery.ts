import type { DatabaseServices } from "@repo/database/core/query";
import { queuedTurnOf, turnStatusOf, turnsAwaitingRunner } from "@repo/database/models/turn-state";
import {
  HandOverListener,
  type QueuedAgentTurn,
  QueuedTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { causeKind, failureKind } from "@repo/runtime/effect";
import { TURN_STATUS, type WireValue } from "@repo/wire";
import { send } from "@vercel/queue";
import {
  Cause,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import { SqlClient } from "effect/sql";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../../auth/auth-deployment.js";
import {
  QUEUE_ACKNOWLEDGED,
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

    return QUEUE_ACKNOWLEDGED;
  }

  const turn = delivered.value;

  return yield* Effect.gen(function* () {
    const status = yield* turnStatusOf(turn.conversationId, turn.turnId);

    if (!Option.contains(status, TURN_STATUS.QUEUED)) return QUEUE_ACKNOWLEDGED;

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

function sendOptions(turn: QueuedAgentTurn, how: TurnPublish) {
  const retentionSeconds = Math.ceil(Duration.toSeconds(TURN_DELIVERY.RETENTION));

  switch (how) {
    case TURN_PUBLISH.KEYED:
      return { retentionSeconds, idempotencyKey: turn.turnId };
    case TURN_PUBLISH.UNKEYED:
      return { retentionSeconds };
    case TURN_PUBLISH.GUARD:
      return {
        retentionSeconds,
        delaySeconds: Math.ceil(Duration.toSeconds(TURN_DELIVERY.GUARD_AFTER)),
      };
  }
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

const outsideTransaction = Effect.flatMap(SqlClient.SqlClient, (client) =>
  Effect.map(Effect.context<DatabaseServices>(), Context.omit(client.transactionService)),
);

const deliveredInProcess = (message: TurnMessage, until: number) =>
  Effect.gen(function* () {
    if (message.guard === true) yield* Effect.sleep(TURN_DELIVERY.GUARD_AFTER);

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
  });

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
        const services = yield* outsideTransaction;
        yield* Effect.forkDetach(
          deliveredInProcess(turnMessage(turn, how), until).pipe(Effect.provideContext(services)),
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
  Effect.map(Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)), (deployment) =>
    Option.exists(
      deployment,
      (named) =>
        named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
    )
      ? VERCEL_TURN_QUEUE
      : inProcessTurnQueue(),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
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
    starting: (turn) =>
      Effect.flatMap(TurnQueue, (queue) => queue.publish(turn, TURN_PUBLISH.GUARD)),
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
    (message) =>
      consumeTurnDelivery(message).pipe(
        Effect.tapCause((cause) =>
          Effect.logWarning(`a queued turn's delivery will come again: ${causeKind(cause)}`),
        ),
      ),
    TURN_DELIVERY.FAILED_AGAIN,
  );
}
