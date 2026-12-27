import type { DatabaseServices } from "@repo/database/core/query";
import { causeKind, failureKind } from "@repo/runtime/effect";
import { BeforeSandboxDelete, SANDBOX_LEASE_TTL, type SandboxDeleting } from "@repo/sandbox";
import {
  type EndedSessions,
  type SandboxSession,
  SandboxSessions,
} from "@repo/sandbox/vercel-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { send } from "@vercel/queue";
import { Cause, Clock, Context, Data, Duration, Effect, Layer, Option, Schema } from "effect";
import { deliveredInProcess } from "../queues/in-process-delivery.js";
import { publishesToVercel } from "../queues/publishes-to-vercel.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import { chargedSessions, figuresAwaited } from "./sandbox-session-charges.js";
import { SANDBOX_USAGE_CHECK } from "./usage-queue-bounds.js";

export type UsageQueueServices = DatabaseServices | SandboxSessions;

class UsageNotPublished extends Data.TaggedError("UsageNotPublished")<{
  readonly topic: string;
  readonly reason: string;
}> {}

interface UsageQueuesService {
  readonly check: (
    sandboxName: string,
    delay: Duration.Duration,
  ) => Effect.Effect<void, UsageNotPublished>;
}

const CheckMessageSchema = Schema.Struct({ sandboxName: Schema.String });

const FIRST_CHECK = Duration.sum(SANDBOX_LEASE_TTL, SANDBOX_USAGE_CHECK.STOP_MARGIN);

const NOTHING_PUBLISHED: UsageQueuesService = {
  check: () => Effect.void,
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

const vercelQueues: UsageQueuesService = {
  check: (sandboxName, delay) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      published(SANDBOX_USAGE_CHECK.TOPIC, SANDBOX_USAGE_CHECK.PUBLISH_WAIT, () =>
        send(
          SANDBOX_USAGE_CHECK.TOPIC,
          { sandboxName },
          {
            idempotencyKey: checkKey(sandboxName, now + Duration.toMillis(delay)),
            delaySeconds: Math.ceil(Duration.toSeconds(delay)),
            retentionSeconds: Math.ceil(Duration.toSeconds(checkRetentionOf(delay))),
          },
        ),
      ),
    ),
};

function stillOpen(session: SandboxSession, now: number): boolean {
  if (session.ended === undefined) return true;

  if (!figuresAwaited(session)) return false;
  const stoppedAt = session.stoppedAt ?? session.createdAt;

  return now - stoppedAt < Duration.toMillis(SANDBOX_USAGE_CHECK.FIGURES_AWAITED_LONGEST);
}

export const consumeSandboxUsageCheck = (sandboxName: string) =>
  Effect.gen(function* () {
    const sessions = yield* (yield* SandboxSessions).sessionsOf(sandboxName);
    const now = yield* Clock.currentTimeMillis;

    const run = yield* chargedSessions(
      sessions.filter((session) => session.ended !== undefined && !figuresAwaited(session)),
    );

    const open = sessions.filter((session) => stillOpen(session, now));
    const givenUp = sessions.filter(figuresAwaited).length - open.filter(figuresAwaited).length;

    if (givenUp > 0) {
      yield* Effect.logWarning(
        `sandbox sessions whose figures never came given up, uncharged: ${givenUp}`,
      );
    }

    if (open.length > 0) {
      yield* (yield* UsageQueues).check(sandboxName, SANDBOX_USAGE_CHECK.CHECK_AGAIN);
    }

    return { ...run, open: open.length };
  }).pipe(Effect.annotateLogs({ sandboxName }));

export const bookSandboxUsageCheck = (sandboxName: string) =>
  Effect.flatMap(UsageQueues, (queues) => queues.check(sandboxName, FIRST_CHECK));

function inProcessQueues(services: Context.Context<UsageQueueServices>): UsageQueuesService {
  const queues: UsageQueuesService = {
    check: (sandboxName, delay) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        deliveredInProcess({
          job: SANDBOX_USAGE_CHECK.TOPIC,
          consume: () => consumeSandboxUsageCheck(sandboxName),
          delay,
          until: now + Duration.toMillis(checkRetentionOf(delay)),
          again: SANDBOX_USAGE_CHECK.FAILED_AGAIN,
          label: "a usage message",
        }),
      ).pipe(Effect.provideContext(services), Effect.provideService(UsageQueues, queues)),
  };

  return queues;
}

export const usageQueuesFromEnvironment = Layer.effect(
  UsageQueues,
  Effect.gen(function* () {
    if (yield* publishesToVercel) return vercelQueues;

    return inProcessQueues(yield* Effect.context<UsageQueueServices>());
  }),
);

const endedCharged = (ended: EndedSessions) =>
  "unread" in ended
    ? Effect.logWarning(`a deleted sandbox's sessions were not read: ${ended.unread.message}`)
    : chargedSessions(ended.sessions);

export const endedSessionsChargedOnDelete = Layer.effect(
  BeforeSandboxDelete,
  Effect.gen(function* () {
    const database = yield* Effect.context<DatabaseServices>();
    const sessions = yield* SandboxSessions;

    return ({ name, provider }: SandboxDeleting) =>
      provider !== SANDBOX_PROVIDER.VERCEL
        ? Effect.void
        : sessions.endedBeforeDelete(name).pipe(
            Effect.flatMap(endedCharged),
            Effect.provideContext(database),
            Effect.catchCause((cause) =>
              Effect.logWarning(
                `a deleted sandbox's sessions were not charged: ${Cause.pretty(cause)}`,
              ),
            ),
            Effect.asVoid,
          );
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
        const check = yield* Effect.option(Schema.decodeUnknownEffect(CheckMessageSchema)(message));

        if (Option.isNone(check)) {
          yield* Effect.logError("a sandbox-usage-checks message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* consumeSandboxUsageCheck(check.value.sandboxName).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(`a sandbox's usage check will come again: ${causeKind(cause)}`),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    SANDBOX_USAGE_CHECK.FAILED_AGAIN,
  );
}
