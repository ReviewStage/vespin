import type { DatabaseServices } from "@repo/database/core/query";
import { sandboxOwner } from "@repo/database/models/sandbox-owners";
import {
  latestChargeOccurredAtForSourcePrefix,
  unsentSandboxChargeIds,
} from "@repo/database/models/usage-charges";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import { causeKind, failureKind } from "@repo/runtime/effect";
import {
  BeforeSandboxDelete,
  SANDBOX_LEASE_TTL,
  type SandboxDeleting,
  type SandboxError,
} from "@repo/sandbox";
import {
  InstaboxUsage,
  type InstaboxUsageService,
  type InstaboxUsageWindow,
} from "@repo/sandbox/instabox-usage";
import {
  type EndedSessions,
  type SandboxSession,
  SandboxSessions,
} from "@repo/sandbox/vercel-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { send } from "@vercel/queue";
import {
  Array as Arr,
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
import type { HttpClient } from "effect/http";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import { BillingEnvironment } from "./billing-environment.js";
import { METRONOME } from "./metronome.js";
import {
  chargedInstaboxWindows,
  chargedSessions,
  figuresAwaited,
} from "./sandbox-session-charges.js";
import { hasBillableInstaboxUsage } from "./sandbox-session-price.js";
import { SANDBOX_USAGE_CHECK, USAGE_SEND } from "./usage-queue-bounds.js";
import { METRONOME_BACKDATING, sendUsageCharges } from "./usage-sending.js";

export type UsageQueueServices =
  | DatabaseServices
  | SandboxSessions
  | InstaboxUsage
  | BillingEnvironment
  | HttpClient.HttpClient;

class UsageNotPublished extends Data.TaggedError("UsageNotPublished")<{
  readonly topic: string;
  readonly reason: string;
}> {}

interface UsageQueuesService {
  readonly check: (
    sandboxName: string,
    delay: Duration.Duration,
    provider?: string,
  ) => Effect.Effect<void, UsageNotPublished>;
  readonly send: (chargeIds: readonly string[]) => Effect.Effect<void, UsageNotPublished>;
}

const CheckMessageSchema = Schema.Struct({
  sandboxName: Schema.String,
  provider: Schema.optionalKey(Schema.String),
});

const SendMessageSchema = Schema.Struct({ chargeIds: Schema.Array(Schema.String) });

const FIRST_CHECK = Duration.sum(SANDBOX_LEASE_TTL, SANDBOX_USAGE_CHECK.STOP_MARGIN);

const HOUR_MS = Duration.toMillis(Duration.hours(1));

const MAX_INSTABOX_SCAN_MS = Duration.toMillis(METRONOME_BACKDATING);

function instaboxSourceBounds(sandboxName: string) {
  return {
    prefix: `${SANDBOX_PROVIDER.INSTABOX}:${sandboxName}:`,
    upperBound: `${SANDBOX_PROVIDER.INSTABOX}:${sandboxName};`,
  };
}

function floorUtcHour(timestampMs: number): number {
  return Math.floor(timestampMs / HOUR_MS) * HOUR_MS;
}

function nextInstaboxCheckDelay(nowMs: number): Duration.Duration {
  const dueAt =
    floorUtcHour(nowMs) + HOUR_MS + Duration.toMillis(SANDBOX_USAGE_CHECK.INSTABOX_HOUR_MARGIN);

  return Duration.millis(Math.max(0, dueAt - nowMs));
}

const NOTHING_PUBLISHED: UsageQueuesService = {
  check: () => Effect.void,
  send: () => Effect.void,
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
  check: (sandboxName, delay, provider) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      published(SANDBOX_USAGE_CHECK.TOPIC, SANDBOX_USAGE_CHECK.PUBLISH_WAIT, () =>
        send(
          SANDBOX_USAGE_CHECK.TOPIC,
          provider === undefined ? { sandboxName } : { sandboxName, provider },
          {
            idempotencyKey: checkKey(sandboxName, now + Duration.toMillis(delay)),
            delaySeconds: Math.ceil(Duration.toSeconds(delay)),
            retentionSeconds: Math.ceil(Duration.toSeconds(checkRetentionOf(delay))),
          },
        ),
      ),
    ),
  send: (chargeIds) =>
    Effect.forEach(
      Arr.chunksOf(chargeIds, METRONOME.INGEST_BATCH),
      (batch) =>
        published(USAGE_SEND.TOPIC, USAGE_SEND.PUBLISH_WAIT, () =>
          send(
            USAGE_SEND.TOPIC,
            { chargeIds: batch },
            { retentionSeconds: Math.ceil(Duration.toSeconds(USAGE_SEND.RETENTION)) },
          ),
        ),
      { discard: true },
    ),
};

const sendPublished = (chargeIds: readonly string[]) =>
  chargeIds.length === 0
    ? Effect.void
    : Effect.flatMap(UsageQueues, (queues) => queues.send(chargeIds));

function stillOpen(session: SandboxSession, now: number): boolean {
  if (session.ended === undefined) return true;

  if (!figuresAwaited(session)) return false;
  const stoppedAt = session.stoppedAt ?? session.createdAt;

  return now - stoppedAt < Duration.toMillis(SANDBOX_USAGE_CHECK.FIGURES_AWAITED_LONGEST);
}

const collectActiveInstaboxHours = (
  instabox: InstaboxUsageService,
  sandboxName: string,
  from: Date,
  to: Date,
): Effect.Effect<
  { readonly windows: readonly InstaboxUsageWindow[]; readonly gone: boolean },
  SandboxError
> =>
  Effect.suspend(() =>
    Effect.gen(function* () {
      const usage = yield* instabox.usageOf(sandboxName, { from, to });

      if (usage === undefined) return { windows: [], gone: true };

      if (!hasBillableInstaboxUsage(usage)) return { windows: [], gone: false };
      const hours = Math.round((to.getTime() - from.getTime()) / HOUR_MS);

      if (hours <= 1) return { windows: [usage], gone: false };
      const mid = new Date(from.getTime() + Math.floor(hours / 2) * HOUR_MS);
      const left = yield* collectActiveInstaboxHours(instabox, sandboxName, from, mid);

      if (left.gone) return { windows: [], gone: true };
      const right = yield* collectActiveInstaboxHours(instabox, sandboxName, mid, to);

      return { windows: [...left.windows, ...right.windows], gone: right.gone };
    }),
  );

const consumeVercelUsageCheck = (sandboxName: string) =>
  Effect.gen(function* () {
    const sessions = yield* (yield* SandboxSessions).sessionsOf(sandboxName);
    const now = yield* Clock.currentTimeMillis;

    const run = yield* chargedSessions(
      sessions.filter((session) => session.ended !== undefined && !figuresAwaited(session)),
    );

    if ((yield* BillingEnvironment).metronome !== undefined) {
      yield* sendPublished(yield* unsentSandboxChargeIds(sandboxName));
    }

    const open = sessions.filter((session) => stillOpen(session, now));
    const givenUp = sessions.filter(figuresAwaited).length - open.filter(figuresAwaited).length;

    if (givenUp > 0) {
      yield* Effect.logWarning(
        `sandbox sessions whose figures never came given up, uncharged: ${givenUp}`,
      );
    }

    if (open.length > 0) {
      yield* (yield* UsageQueues).check(
        sandboxName,
        SANDBOX_USAGE_CHECK.CHECK_AGAIN,
        SANDBOX_PROVIDER.VERCEL,
      );
    }

    return { ...run, open: open.length };
  }).pipe(Effect.annotateLogs({ sandboxName, provider: SANDBOX_PROVIDER.VERCEL }));

const consumeInstaboxUsageCheck = (sandboxName: string) =>
  Effect.gen(function* () {
    const owner = yield* sandboxOwner(sandboxName);

    if (Option.isNone(owner)) {
      yield* Effect.logWarning(`instabox sandbox with no owner passed by: ${sandboxName}`);

      return { ended: 0, charged: 0, unowned: 1, unpriced: 0, unsentIds: [], open: 0 };
    }

    const instabox = yield* InstaboxUsage;
    const now = yield* Clock.currentTimeMillis;
    const currentHourMs = floorUtcHour(now);
    const { prefix, upperBound } = instaboxSourceBounds(sandboxName);

    const latest = yield* latestChargeOccurredAtForSourcePrefix(
      USAGE_KIND.SANDBOX_SESSION,
      prefix,
      upperBound,
    );

    const earliestAllowedMs = floorUtcHour(currentHourMs - MAX_INSTABOX_SCAN_MS);

    const scanFromMs = Math.max(
      earliestAllowedMs,
      latest === undefined
        ? floorUtcHour(owner.value.createdAt.getTime())
        : floorUtcHour(latest.getTime()) + HOUR_MS,
    );

    const collected =
      scanFromMs < currentHourMs
        ? yield* collectActiveInstaboxHours(
            instabox,
            sandboxName,
            new Date(scanFromMs),
            new Date(currentHourMs),
          )
        : { windows: [], gone: false };

    const run = yield* chargedInstaboxWindows(sandboxName, collected.windows);

    if ((yield* BillingEnvironment).metronome !== undefined) {
      yield* sendPublished(yield* unsentSandboxChargeIds(sandboxName));
    }

    let open = false;

    if (!collected.gone) {
      const current =
        now > currentHourMs
          ? yield* instabox.usageOf(sandboxName, {
              from: new Date(currentHourMs),
              to: new Date(now),
            })
          : undefined;

      if (current !== undefined && hasBillableInstaboxUsage(current)) {
        open = true;
      } else if (now <= currentHourMs || current !== undefined) {
        open = yield* instabox.isActive(sandboxName);
      }
    }

    if (open) {
      yield* (yield* UsageQueues).check(
        sandboxName,
        nextInstaboxCheckDelay(now),
        SANDBOX_PROVIDER.INSTABOX,
      );
    }

    return { ...run, open: open ? 1 : 0 };
  }).pipe(Effect.annotateLogs({ sandboxName, provider: SANDBOX_PROVIDER.INSTABOX }));

export const consumeSandboxUsageCheck = (sandboxName: string, provider?: string) =>
  Effect.gen(function* () {
    if (provider === SANDBOX_PROVIDER.INSTABOX) {
      return yield* consumeInstaboxUsageCheck(sandboxName);
    }

    if (provider === undefined || provider === SANDBOX_PROVIDER.VERCEL) {
      return yield* consumeVercelUsageCheck(sandboxName);
    }

    const unsentIds: readonly string[] = [];

    return {
      ended: 0,
      charged: 0,
      unowned: 0,
      unpriced: 0,
      unsentIds,
      open: 0,
    };
  });

export const bookSandboxUsageCheck = (sandboxName: string, provider?: string) =>
  Effect.gen(function* () {
    const queues = yield* UsageQueues;

    if (provider === SANDBOX_PROVIDER.INSTABOX) {
      const now = yield* Clock.currentTimeMillis;

      return yield* queues.check(
        sandboxName,
        nextInstaboxCheckDelay(now),
        SANDBOX_PROVIDER.INSTABOX,
      );
    }

    return yield* queues.check(sandboxName, FIRST_CHECK, provider);
  });

const deliveredInProcess = <R>(
  delivery: Effect.Effect<unknown, unknown, R>,
  delay: Duration.Duration,
  retention: Duration.Duration,
  failedAgain: Duration.Duration,
) =>
  Effect.gen(function* () {
    const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(retention);
    yield* Effect.sleep(delay);

    while (true) {
      const failed = yield* delivery.pipe(
        Effect.as(false),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.as(
                Effect.logWarning(`a usage message will be delivered again: ${causeKind(cause)}`),
                true,
              ),
        ),
      );

      if (!failed) return;
      yield* Effect.sleep(failedAgain);

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  });

function inProcessQueues(services: Context.Context<UsageQueueServices>): UsageQueuesService {
  const queues: UsageQueuesService = {
    check: (sandboxName, delay, provider) =>
      Effect.asVoid(
        Effect.forkDetach(
          deliveredInProcess(
            consumeSandboxUsageCheck(sandboxName, provider),
            delay,
            checkRetentionOf(delay),
            SANDBOX_USAGE_CHECK.FAILED_AGAIN,
          ).pipe(Effect.provideContext(services), Effect.provideService(UsageQueues, queues)),
        ),
      ),
    send: (chargeIds) =>
      Effect.asVoid(
        Effect.forkDetach(
          deliveredInProcess(
            sendUsageCharges(chargeIds),
            Duration.zero,
            USAGE_SEND.RETENTION,
            USAGE_SEND.FAILED_AGAIN,
          ).pipe(Effect.provideContext(services)),
        ),
      ),
  };

  return queues;
}

export const usageQueuesFromEnvironment = Layer.effect(
  UsageQueues,
  Effect.gen(function* () {
    const deployment = yield* Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT));
    const named = Option.getOrUndefined(deployment);

    if (named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW) {
      return vercelQueues;
    }

    return inProcessQueues(yield* Effect.context<UsageQueueServices>());
  }).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

const endedCharged = (ended: EndedSessions) =>
  "unread" in ended
    ? Effect.logWarning(`a deleted sandbox's sessions were not read: ${ended.unread.message}`)
    : Effect.flatMap(chargedSessions(ended.sessions), (run) => sendPublished(run.unsentIds));

export const endedSessionsChargedOnDelete = Layer.effect(
  BeforeSandboxDelete,
  Effect.gen(function* () {
    const database = yield* Effect.context<DatabaseServices>();
    const queues = yield* UsageQueues;
    const sessions = yield* SandboxSessions;

    return ({ name, provider }: SandboxDeleting) => {
      if (provider === SANDBOX_PROVIDER.INSTABOX) {
        return Effect.flatMap(Clock.currentTimeMillis, (now) =>
          queues.check(name, nextInstaboxCheckDelay(now), SANDBOX_PROVIDER.INSTABOX),
        ).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning(
              `a deleted instabox sandbox's final usage check was not booked: ${Cause.pretty(cause)}`,
            ),
          ),
          Effect.asVoid,
        );
      }

      return provider !== SANDBOX_PROVIDER.VERCEL
        ? Effect.void
        : sessions.endedBeforeDelete(name).pipe(
            Effect.flatMap(endedCharged),
            Effect.provideContext(database),
            Effect.provideService(UsageQueues, queues),
            Effect.catchCause((cause) =>
              Effect.logWarning(
                `a deleted sandbox's sessions were not charged or sent: ${Cause.pretty(cause)}`,
              ),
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
    (message) =>
      Effect.gen(function* () {
        const check = yield* Effect.option(Schema.decodeUnknownEffect(CheckMessageSchema)(message));

        if (Option.isNone(check)) {
          yield* Effect.logError("a sandbox-usage-checks message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* consumeSandboxUsageCheck(check.value.sandboxName, check.value.provider).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(`a sandbox's usage check will come again: ${causeKind(cause)}`),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    SANDBOX_USAGE_CHECK.FAILED_AGAIN,
  );
}

export function usageSendsHandler(
  services: Context.Context<UsageQueueServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    (message) =>
      Effect.gen(function* () {
        const sent = yield* Effect.option(Schema.decodeUnknownEffect(SendMessageSchema)(message));

        if (Option.isNone(sent)) {
          yield* Effect.logError("a usage-sends message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* sendUsageCharges(sent.value.chargeIds).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(`usage will be sent again: ${causeKind(cause)}`),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    USAGE_SEND.FAILED_AGAIN,
  );
}
