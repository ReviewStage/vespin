import { createHash } from "node:crypto";
import { type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { causeKind, failureCode, failureDetail, failureKind } from "@repo/runtime/effect";
import type { WireValue } from "@repo/wire";
import { send } from "@vercel/queue";
import { Cause, Clock, Context, Data, Duration, Effect, Layer, Option, Schema } from "effect";
import { deliveredInProcess } from "../queues/in-process-delivery.js";
import { publishesToVercel } from "../queues/publishes-to-vercel.js";
import {
  QUEUE_ACKNOWLEDGED,
  QUEUE_UNDECODABLE,
  type QueueAnswer,
  queueConsumer,
} from "../queues/queue-consumer.js";
import { DUE_CHECK } from "./due-check-bounds.js";
import {
  DUE_CHECK_OUTCOME,
  type DueCheckHandler,
  type DueCheckHandlers,
  type DueCheckServices,
} from "./due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "./due-check-handlers.js";

const SCHEMA_MISMATCH_CLASS = "42";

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
    caughtUpAt: number | undefined,
  ) => Effect.Effect<void, DueCheckNotPublished, DueCheckServices>;
}

type QueueSend = (
  topic: string,
  message: DueCheckMessage,
  options: {
    readonly idempotencyKey: string;
    readonly delaySeconds: number;
    readonly retentionSeconds: number;
  },
) => Promise<{ readonly messageId: string | null }>;

interface DueCheckSend {
  readonly idempotencyKey: string;
  readonly delay: Duration.Duration;
  readonly retention: Duration.Duration;
}

export const DueCheckRegistry = Context.Reference<DueCheckHandlers<string>>(
  "@repo/service/DueCheckRegistry",
  { defaultValue: () => DUE_CHECK_HANDLERS },
);

function idempotencyKeyOf(
  { kind, id, dueAt, leg }: DueCheckMessage,
  caughtUpAt: number | undefined,
): string {
  const named = JSON.stringify(
    caughtUpAt === undefined
      ? [kind, id, dueAt, leg]
      : [
          kind,
          id,
          dueAt,
          leg,
          Math.floor(caughtUpAt / Duration.toMillis(DUE_CHECK.RETAINED_PAST_DUE)),
        ],
  );

  return createHash("sha256").update(named).digest("hex");
}

function failedAgain(deliveryCount: number): Duration.Duration {
  return Duration.min(
    Duration.times(DUE_CHECK.FAILED_AGAIN, 2 ** (deliveryCount - 1)),
    DUE_CHECK.FAILED_AGAIN_LONGEST,
  );
}

function sendOf(
  message: DueCheckMessage,
  caughtUpAt: number | undefined,
  now: number,
): DueCheckSend {
  const deliverAt = Math.min(message.dueAt, now + Duration.toMillis(DUE_CHECK.LONGEST_DELAY));
  const delay = Duration.seconds(Math.max(0, Math.ceil((deliverAt - now) / 1000)));

  return {
    idempotencyKey: idempotencyKeyOf(message, caughtUpAt),
    delay,
    retention: Duration.sum(delay, DUE_CHECK.RETAINED_PAST_DUE),
  };
}

function handlerOf(handlers: DueCheckHandlers<string>, kind: string): DueCheckHandler | undefined {
  return Object.hasOwn(handlers, kind) ? handlers[kind] : undefined;
}

const publishedAgain = (message: DueCheckMessage, caughtUpAt: number | undefined) =>
  Effect.flatMap(DueChecks, (queue) => queue.publish(message, caughtUpAt));

const consumeDueCheck = (message: DueCheckMessage) =>
  Effect.gen(function* () {
    const handler = handlerOf(yield* DueCheckRegistry, message.kind);

    if (handler === undefined) {
      return yield* Effect.logError("a due check of a kind no handler takes is dropped");
    }

    if ((yield* Clock.currentTimeMillis) < message.dueAt) {
      return yield* publishedAgain({ ...message, leg: message.leg + 1 }, undefined);
    }

    const answer = yield* handler.handle(message.id, message.dueAt);

    if (answer.outcome !== DUE_CHECK_OUTCOME.MOVED) return;

    if (answer.dueAt <= message.dueAt) {
      return yield* Effect.logError("a due check moved to no later time is dropped");
    }

    yield* publishedAgain({ ...message, dueAt: answer.dueAt, leg: 0 }, undefined);
  }).pipe(
    Effect.catchIf(
      (failure) =>
        Option.exists(failureCode(failure), (code) => code.startsWith(SCHEMA_MISMATCH_CLASS)),
      (failure) =>
        Effect.logWarning(
          `a due check is left to the reconcile: ${[failureKind(failure), ...Option.toArray(failureDetail(failure))].join(", ")}`,
        ),
    ),
    Effect.annotateLogs({ dueCheckKind: message.kind, dueCheckId: message.id }),
  );

const consumeDueCheckMessage = /* @__PURE__ */ Effect.fn("web/consumeDueCheckMessage")(function* (
  message: WireValue,
): Effect.fn.Return<QueueAnswer, unknown, DueCheckServices> {
  const decoded = yield* Effect.option(decodeDueCheckMessage(message));

  if (Option.isNone(decoded)) {
    yield* Effect.logError("a due-checks message did not decode; it is dropped");

    return QUEUE_UNDECODABLE;
  }

  const { kind, id } = decoded.value;

  yield* consumeDueCheck(decoded.value).pipe(
    Effect.tapCause((cause) =>
      Effect.logWarning(`a due check will be delivered again: ${causeKind(cause)}`),
    ),
    Effect.annotateLogs({ dueCheckKind: kind, dueCheckId: id }),
  );

  return QUEUE_ACKNOWLEDGED;
});

const queuedDueChecks = (sending: QueueSend): DueChecksService => ({
  publish: (message, caughtUpAt) =>
    Effect.gen(function* () {
      const sent = sendOf(message, caughtUpAt, yield* Clock.currentTimeMillis);

      return yield* Effect.tryPromise({
        try: () =>
          sending(DUE_CHECK.TOPIC, message, {
            idempotencyKey: sent.idempotencyKey,
            delaySeconds: Duration.toSeconds(sent.delay),
            retentionSeconds: Math.ceil(Duration.toSeconds(sent.retention)),
          }),
        catch: (failure) => new DueCheckNotPublished({ reason: failureKind(failure) }),
      }).pipe(
        Effect.timeoutOption(DUE_CHECK.PUBLISH_WAIT),
        Effect.flatMap((published) =>
          Option.isSome(published)
            ? Effect.void
            : Effect.fail(new DueCheckNotPublished({ reason: "the publish outlasted its bound" })),
        ),
      );
    }),
});

function inProcessDueChecks(): DueChecksService {
  const kept = new Map<string, number>();

  return {
    publish: (message, caughtUpAt) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;

        for (const [key, until] of kept) if (until <= now) kept.delete(key);
        const sent = sendOf(message, caughtUpAt, now);

        if (kept.has(sent.idempotencyKey)) return;
        const until = now + Duration.toMillis(sent.retention);
        kept.set(sent.idempotencyKey, until);
        yield* deliveredInProcess({
          queue: DUE_CHECK.TOPIC,
          consume: () => consumeDueCheck(message),
          delay: sent.delay,
          until,
          again: failedAgain,
          label: "a due check",
        });
      }),
  };
}

const DueChecks = Context.Reference<DueChecksService>("@repo/service/DueChecks", {
  defaultValue: inProcessDueChecks,
});

export const dueChecksFromEnvironment = Layer.effect(
  DueChecks,
  Effect.map(publishesToVercel, (toVercel) =>
    toVercel ? queuedDueChecks(send) : inProcessDueChecks(),
  ),
);

export const dueChecksQueuedWith = (sending: QueueSend) =>
  Layer.succeed(DueChecks, queuedDueChecks(sending));

const armedOn = (queue: DueChecksService, check: DueCheck<string>) =>
  queue.publish({ ...check, leg: 0 }, undefined).pipe(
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

    const published = yield* Effect.forEach(
      overdue,
      ({ id, dueAt }) =>
        publishedAgain({ kind, id, dueAt, leg: 0 }, now).pipe(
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
  return queueConsumer(services, DUE_CHECK.TOPIC, consumeDueCheckMessage, failedAgain);
}
