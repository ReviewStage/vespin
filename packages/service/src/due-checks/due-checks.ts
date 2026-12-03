import { type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { causeKind, failureKind } from "@repo/runtime/effect";
import type { WireValue } from "@repo/wire";
import { send } from "@vercel/queue";
import {
  Cause,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import { SqlClient } from "effect/sql";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { QUEUE_ACKNOWLEDGED, type QueueAnswer, queueConsumer } from "../queues/queue-consumer.js";
import { DUE_CHECK } from "./due-check-bounds.js";
import {
  DUE_CHECK_OUTCOME,
  type DueCheckHandler,
  type DueCheckHandlers,
  type DueCheckServices,
} from "./due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "./due-check-handlers.js";

const DueCheckMessageSchema = Schema.Struct({
  kind: Schema.String,
  id: Schema.String,
  dueAt: Schema.Int,
  leg: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

type DueCheckMessage = typeof DueCheckMessageSchema.Type;

const decodeDueCheckMessage = Schema.decodeUnknownEffect(DueCheckMessageSchema);

class DueCheckNotPublished extends Data.TaggedError("DueCheckNotPublished")<{
  readonly reason: string;
}> {}

interface DueChecksService {
  readonly publish: (
    message: DueCheckMessage,
  ) => Effect.Effect<void, DueCheckNotPublished, DueCheckServices>;
}

interface DueCheckSend {
  readonly idempotencyKey: string;
  readonly delay: Duration.Duration;
  readonly retention: Duration.Duration;
}

export const DueCheckRegistry = Context.Reference<DueCheckHandlers<string>>(
  "@repo/service/DueCheckRegistry",
  { defaultValue: () => DUE_CHECK_HANDLERS },
);

function idempotencyKeyOf({ kind, id, dueAt, leg }: DueCheckMessage): string {
  return JSON.stringify([kind, id, dueAt, leg]);
}

function sendOf(message: DueCheckMessage, now: number): DueCheckSend {
  const deliverAt = Math.min(message.dueAt, now + Duration.toMillis(DUE_CHECK.LONGEST_DELAY));
  const delay = Duration.seconds(Math.max(0, Math.ceil((deliverAt - now) / 1000)));

  return {
    idempotencyKey: idempotencyKeyOf(message),
    delay,
    retention: Duration.sum(delay, DUE_CHECK.RETAINED_PAST_DUE),
  };
}

function handlerOf(handlers: DueCheckHandlers<string>, kind: string): DueCheckHandler | undefined {
  return Object.hasOwn(handlers, kind) ? handlers[kind] : undefined;
}

const publishedAgain = (message: DueCheckMessage) =>
  Effect.flatMap(DueChecks, (queue) => queue.publish(message));

const consumeDueCheck = (message: DueCheckMessage) =>
  Effect.gen(function* () {
    const handler = handlerOf(yield* DueCheckRegistry, message.kind);

    if (handler === undefined) {
      return yield* Effect.logError("a due check of a kind no handler takes is dropped");
    }

    if ((yield* Clock.currentTimeMillis) < message.dueAt) {
      return yield* publishedAgain({ ...message, leg: message.leg + 1 });
    }

    const answer = yield* handler.handle(message.id, message.dueAt);

    if (answer.outcome !== DUE_CHECK_OUTCOME.MOVED) return;

    if (answer.dueAt <= message.dueAt) {
      return yield* Effect.logError("a due check moved to no later time is dropped");
    }

    yield* publishedAgain({ ...message, dueAt: answer.dueAt, leg: 0 });
  }).pipe(Effect.annotateLogs({ dueCheckKind: message.kind, dueCheckId: message.id }));

const consumeDueCheckMessage = /* @__PURE__ */ Effect.fn("web/consumeDueCheckMessage")(function* (
  message: WireValue,
): Effect.fn.Return<QueueAnswer, unknown, DueCheckServices> {
  const decoded = yield* Effect.option(decodeDueCheckMessage(message));

  if (Option.isNone(decoded)) {
    yield* Effect.logError("a due-checks message did not decode; it is dropped");

    return QUEUE_ACKNOWLEDGED;
  }

  yield* consumeDueCheck(decoded.value);

  return QUEUE_ACKNOWLEDGED;
});

const VERCEL_DUE_CHECKS: DueChecksService = {
  publish: (message) =>
    Effect.gen(function* () {
      const sent = sendOf(message, yield* Clock.currentTimeMillis);

      return yield* Effect.tryPromise(() =>
        send(DUE_CHECK.TOPIC, message, {
          idempotencyKey: sent.idempotencyKey,
          delaySeconds: Duration.toSeconds(sent.delay),
          retentionSeconds: Math.ceil(Duration.toSeconds(sent.retention)),
        }),
      ).pipe(
        Effect.timeoutOption(DUE_CHECK.PUBLISH_WAIT),
        Effect.mapError((failure) => new DueCheckNotPublished({ reason: failureKind(failure) })),
        Effect.flatMap((published) =>
          Option.isSome(published)
            ? Effect.void
            : Effect.fail(new DueCheckNotPublished({ reason: "the publish outlasted its bound" })),
        ),
      );
    }),
};

const outsideTransaction = Effect.flatMap(SqlClient.SqlClient, (client) =>
  Effect.map(Effect.context<DueCheckServices>(), Context.omit(client.transactionService)),
);

const deliveredInProcess = (message: DueCheckMessage, sent: DueCheckSend) =>
  Effect.gen(function* () {
    const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(sent.retention);
    yield* Effect.sleep(sent.delay);

    while (true) {
      const failed = yield* consumeDueCheck(message).pipe(
        Effect.as(false),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.as(
                Effect.logWarning(`a due check will be delivered again: ${causeKind(cause)}`),
                true,
              ),
        ),
      );

      if (!failed) return;
      yield* Effect.sleep(DUE_CHECK.FAILED_AGAIN);

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  });

function inProcessDueChecks(): DueChecksService {
  const kept = new Map<string, number>();

  return {
    publish: (message) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;

        for (const [key, until] of kept) if (until <= now) kept.delete(key);
        const sent = sendOf(message, now);

        if (kept.has(sent.idempotencyKey)) return;
        kept.set(sent.idempotencyKey, now + Duration.toMillis(sent.retention));
        const services = yield* outsideTransaction;
        yield* Effect.forkDetach(
          deliveredInProcess(message, sent).pipe(Effect.provideContext(services)),
        );
      }),
  };
}

const DueChecks = Context.Reference<DueChecksService>("@repo/service/DueChecks", {
  defaultValue: inProcessDueChecks,
});

export const dueChecksFromEnvironment = Layer.effect(
  DueChecks,
  Effect.map(Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)), (deployment) =>
    Option.exists(
      deployment,
      (named) =>
        named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
    )
      ? VERCEL_DUE_CHECKS
      : inProcessDueChecks(),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

const armedOn = (queue: DueChecksService, check: DueCheck<string>) =>
  queue.publish({ ...check, leg: 0 }).pipe(
    Effect.catch((failure) => Effect.logWarning(`a due check was not armed: ${failure.reason}`)),
    Effect.annotateLogs({ dueCheckKind: check.kind, dueCheckId: check.id }),
  );

export const dueCheckArmed = (check: DueCheck<string>) =>
  Effect.flatMap(DueChecks, (queue) => armedOn(queue, check));

class OverdueChecksFailed extends Data.TaggedError("OverdueChecksFailed")<{
  readonly kinds: readonly string[];
}> {}

const overdueRepublished = (
  kind: string,
  handler: DueCheckHandler,
  now: number,
  graceMs: number,
  limit: number,
) =>
  Effect.gen(function* () {
    const overdue = yield* handler.overdue(now, graceMs, limit);

    // Note that a publish that failed is counted apart from one that landed, and fails the kind, since its check is still lost.
    const published = yield* Effect.forEach(
      overdue,
      ({ id, dueAt }) =>
        publishedAgain({ kind, id, dueAt, leg: 0 }).pipe(
          Effect.as(true),
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(`an overdue due check was not republished: ${failure.reason}`).pipe(
                Effect.annotateLogs({ dueCheckId: id }),
              ),
              false,
            ),
          ),
        ),
      { concurrency: DUE_CHECK.REPUBLISH_CONCURRENCY },
    );

    const caught = published.filter(Boolean).length;
    const notPublished = published.length - caught;

    yield* Effect.logInfo("overdue due checks were republished").pipe(
      Effect.annotateLogs({ caught, notPublished }),
    );

    return notPublished > 0 ? undefined : caught;
  }).pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.as(
            Effect.logError(`a due-check kind's overdue read failed: ${causeKind(cause)}`),
            undefined,
          ),
    ),
    Effect.annotateLogs({ dueCheckKind: kind }),
  );

/**
 * The reconcile's timer catch-up: every kind's checks overdue by more than
 * the grace are published again as the message a timer is armed with, never
 * acted on here, so a check has one path whatever armed it, and the queue's
 * key drops one whose first publish still stands. A kind registered later
 * joins on its own. Each kind logs what it caught; a catch is a timer lost,
 * so a bug's signal. Every kind is read before a kind whose read or
 * publish failed fails the call.
 */
export const republishOverdueDueChecks = /* @__PURE__ */ Effect.fn("web/republishOverdueDueChecks")(
  function* (now: number, graceMs: number, limit: number) {
    const failed: string[] = [];
    let caught = 0;

    for (const [kind, handler] of Object.entries(yield* DueCheckRegistry)) {
      const republished = yield* overdueRepublished(kind, handler, now, graceMs, limit);

      if (republished === undefined) failed.push(kind);
      else caught += republished;
    }

    if (failed.length > 0) return yield* new OverdueChecksFailed({ kinds: failed });

    return caught;
  },
);

export const dueCheckListener = Layer.effect(
  DueCheckListener,
  Effect.map(Effect.context<DueCheckServices>(), (reach) => ({
    heard: (check: DueCheck) =>
      Effect.flatMap(DueChecks, (queue) =>
        armedOn(queue, check).pipe(Effect.provideContext(reach)),
      ),
  })),
);

export function dueChecksHandler(
  services: Context.Context<DueCheckServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    (message) =>
      consumeDueCheckMessage(message).pipe(
        Effect.tapCause((cause) =>
          Effect.logWarning(`a due check will be delivered again: ${causeKind(cause)}`),
        ),
      ),
    DUE_CHECK.FAILED_AGAIN,
  );
}
