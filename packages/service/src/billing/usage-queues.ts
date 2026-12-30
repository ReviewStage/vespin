import type { DatabaseServices } from "@repo/database/core/query";
import { latestChargeOccurredAt } from "@repo/database/models/usage-charges";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import { causeKind, failureKind } from "@repo/runtime/effect";
import { BeforeSandboxDelete, type SandboxDeleting } from "@repo/sandbox";
import { InstaboxUsage } from "@repo/sandbox/instabox-usage";
import { SandboxSessions } from "@repo/sandbox/vercel-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { send } from "@vercel/queue";
import { Cause, Clock, Context, Data, Duration, Effect, Layer, Option, Schema } from "effect";
import { deliveredInProcess } from "../queues/in-process-delivery.js";
import { publishesToVercel } from "../queues/publishes-to-vercel.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import { instaboxUsageMeter } from "./instabox-usage-meter.js";
import { chargedUsage } from "./sandbox-usage-charges.js";
import { type SandboxUsageMeter, SandboxUsageMeters } from "./sandbox-usage-meter.js";
import { SANDBOX_USAGE_CHECK } from "./usage-queue-bounds.js";
import { vercelUsageMeter } from "./vercel-usage-meter.js";

export type UsageQueueServices = DatabaseServices | SandboxUsageMeters;

class UsageNotPublished extends Data.TaggedError("UsageNotPublished")<{
  readonly topic: string;
  readonly reason: string;
}> {}

const SandboxMeteredSchema = Schema.Struct({
  sandboxName: Schema.String,
  provider: Schema.String.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(SANDBOX_PROVIDER.VERCEL)),
  ),
});

type SandboxMetered = typeof SandboxMeteredSchema.Type;

interface UsageQueuesService {
  readonly check: (
    metered: SandboxMetered,
    delay: Duration.Duration,
  ) => Effect.Effect<void, UsageNotPublished>;
  readonly book: (metered: SandboxMetered) => Effect.Effect<void, UsageNotPublished>;
}

export const sandboxUsageMeters = Layer.effect(
  SandboxUsageMeters,
  Effect.gen(function* () {
    return new Map<string, SandboxUsageMeter>([
      [SANDBOX_PROVIDER.VERCEL, vercelUsageMeter(yield* SandboxSessions)],
      [SANDBOX_PROVIDER.INSTABOX, instaboxUsageMeter(yield* InstaboxUsage)],
    ]);
  }),
);

const NOTHING_PUBLISHED: UsageQueuesService = {
  check: () => Effect.void,
  book: () => Effect.void,
};

export const UsageQueues = Context.Reference<UsageQueuesService>("@repo/service/UsageQueues", {
  defaultValue: () => NOTHING_PUBLISHED,
});

function checkRetentionOf(delay: Duration.Duration): Duration.Duration {
  return Duration.sum(delay, SANDBOX_USAGE_CHECK.RETAINED_PAST_DUE);
}

function checkKey(sandboxName: string, dueAt: number): string {
  const span = Math.floor(dueAt / Duration.toMillis(SANDBOX_USAGE_CHECK.CHECK_AGAIN));

  return JSON.stringify([sandboxName, span]);
}

const published = <A>(topic: string, wait: Duration.Duration, sent: () => Promise<A>) =>
  Effect.tryPromise(sent).pipe(
    Effect.timeoutOption(wait),
    Effect.mapError((failure) => new UsageNotPublished({ topic, reason: failureKind(failure) })),
    Effect.flatMap((answered) =>
      Option.isSome(answered)
        ? Effect.void
        : Effect.fail(new UsageNotPublished({ topic, reason: "the publish outlasted its bound" })),
    ),
  );

const checkPublished: UsageQueuesService["check"] = ({ sandboxName, provider }, delay) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    published(SANDBOX_USAGE_CHECK.TOPIC, SANDBOX_USAGE_CHECK.PUBLISH_WAIT, () =>
      send(
        SANDBOX_USAGE_CHECK.TOPIC,
        { sandboxName, provider },
        {
          idempotencyKey: checkKey(sandboxName, now + Duration.toMillis(delay)),
          delaySeconds: Math.ceil(Duration.toSeconds(delay)),
          retentionSeconds: Math.ceil(Duration.toSeconds(checkRetentionOf(delay))),
        },
      ),
    ),
  );

export const consumeSandboxUsageCheck = ({ sandboxName, provider }: SandboxMetered) =>
  Effect.gen(function* () {
    const meter = (yield* SandboxUsageMeters).get(provider);

    if (meter === undefined) {
      yield* Effect.logWarning("a usage check of a provider with no meter passed by");

      return { charged: 0 };
    }

    const lastOccurredAt =
      meter.sourcePrefix === undefined
        ? undefined
        : yield* latestChargeOccurredAt(
            USAGE_KIND.SANDBOX_SESSION,
            meter.sourcePrefix(sandboxName),
          );

    const { records, nextCheckIn } = yield* meter.check(sandboxName, lastOccurredAt);
    const run = yield* chargedUsage(records);

    if (nextCheckIn !== undefined) {
      yield* (yield* UsageQueues).check({ sandboxName, provider }, nextCheckIn);
    }

    return run;
  }).pipe(Effect.annotateLogs({ sandboxName, provider }));

export const bookSandboxUsageCheck = (metered: SandboxMetered) =>
  Effect.flatMap(UsageQueues, (queues) => queues.book(metered));

export function usageQueuesOver(
  meters: SandboxUsageMeters["Service"],
  check: UsageQueuesService["check"],
): UsageQueuesService {
  return {
    check,
    book: (metered) => {
      const meter = meters.get(metered.provider);

      return meter === undefined
        ? Effect.void
        : Effect.flatMap(meter.firstCheckDelay, (delay) => check(metered, delay));
    },
  };
}

function inProcessQueues(services: Context.Context<UsageQueueServices>): UsageQueuesService {
  const queues = usageQueuesOver(Context.get(services, SandboxUsageMeters), (metered, delay) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      deliveredInProcess({
        job: SANDBOX_USAGE_CHECK.TOPIC,
        consume: () => consumeSandboxUsageCheck(metered),
        delay,
        until: now + Duration.toMillis(checkRetentionOf(delay)),
        again: SANDBOX_USAGE_CHECK.FAILED_AGAIN,
        label: "a usage message",
      }),
    ).pipe(Effect.provideContext(services), Effect.provideService(UsageQueues, queues)),
  );

  return queues;
}

export const usageQueuesFromEnvironment = Layer.effect(
  UsageQueues,
  Effect.gen(function* () {
    if (yield* publishesToVercel) {
      return usageQueuesOver(yield* SandboxUsageMeters, checkPublished);
    }

    return inProcessQueues(yield* Effect.context<UsageQueueServices>());
  }),
);

export const usageChargedOnDelete = Layer.effect(
  BeforeSandboxDelete,
  Effect.gen(function* () {
    const database = yield* Effect.context<DatabaseServices>();
    const meters = yield* SandboxUsageMeters;

    return ({ name, provider }: SandboxDeleting) => {
      const meter = meters.get(provider);

      if (meter === undefined) return Effect.void;

      return meter.beforeDelete(name).pipe(
        Effect.flatMap(chargedUsage),
        Effect.provideContext(database),
        Effect.catchCause((cause) =>
          Effect.logWarning(`a deleted sandbox's usage was not charged: ${Cause.pretty(cause)}`),
        ),
        Effect.asVoid,
      );
    };
  }),
);

export function sandboxUsageChecksHandler(
  services: Context.Context<UsageQueueServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    SANDBOX_USAGE_CHECK.TOPIC,
    (message) =>
      Effect.gen(function* () {
        const check = yield* Effect.option(
          Schema.decodeUnknownEffect(SandboxMeteredSchema)(message),
        );

        if (Option.isNone(check)) {
          yield* Effect.logError("a sandbox-usage-checks message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* consumeSandboxUsageCheck(check.value).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(`a sandbox's usage check will come again: ${causeKind(cause)}`),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    SANDBOX_USAGE_CHECK.FAILED_AGAIN,
  );
}
