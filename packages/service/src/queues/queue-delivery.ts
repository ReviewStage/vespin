import * as Sentry from "@sentry/effect";
import { Clock, Duration, Effect } from "effect";
import type { BASE_SNAPSHOT_BUILD } from "../agents/base-snapshot-build-bounds.js";
import type { TURN_DELIVERY } from "../agents/coder-host/turn-delivery-bounds.js";
import type { SANDBOX_RELEASE } from "../agents/sandbox-release-bounds.js";
import type { AUTOMATION_RUNS } from "../automations/automation-run-bounds.js";
import type { DUE_CHECK } from "../due-checks/due-check-bounds.js";
import type { GITHUB_DELIVERY_READ } from "../github/github-delivery-read-bounds.js";
import type { SLACK_INBOUND } from "../slack/slack-inbound-bounds.js";

export type QueueName = (
  | typeof AUTOMATION_RUNS
  | typeof BASE_SNAPSHOT_BUILD
  | typeof DUE_CHECK
  | typeof GITHUB_DELIVERY_READ
  | typeof SANDBOX_RELEASE
  | typeof SLACK_INBOUND
  | typeof TURN_DELIVERY
)["TOPIC"];

export const QUEUE_DROP = { UNDECODABLE: "undecodable", EXPIRED: "expired" } as const;

export type QueueDrop = (typeof QUEUE_DROP)[keyof typeof QUEUE_DROP];

const QUEUE_METRIC = {
  DELIVERY_MILLIS: "app.queue.delivery_ms",
  RETRIES: "app.queue.retries",
  DROPPED: "app.queue.dropped",
} as const;

export function queueDeliverySpan<Queue extends QueueName>(queue: Queue) {
  return `web/queueDelivery/${queue}` as const;
}

export const queueDropCounted = (queue: QueueName, reason: QueueDrop): Effect.Effect<void> =>
  Effect.sync(() => {
    Sentry.metrics.count(QUEUE_METRIC.DROPPED, 1, { attributes: { queue, reason } });
  });

const spannedWithoutErrorText =
  (queue: QueueName) =>
  <A, E, R>(delivered: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.exit(delivered).pipe(
      Effect.withSpan(queueDeliverySpan(queue), { attributes: { queue } }),
      Effect.flatten,
    );

export const deliveryMeasured = <A, E, R>(
  queue: QueueName,
  deliveryCount: number,
  consumed: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    if (deliveryCount > 1) Sentry.metrics.count(QUEUE_METRIC.RETRIES, 1, { attributes: { queue } });
    const began = yield* Clock.monotonicTimeNanos;

    return yield* Effect.onExit(consumed, () =>
      Effect.map(Clock.monotonicTimeNanos, (ended) => {
        Sentry.metrics.distribution(
          QUEUE_METRIC.DELIVERY_MILLIS,
          Duration.toMillis(Duration.nanos(ended - began)),
          { unit: "millisecond", attributes: { queue } },
        );
      }),
    );
  }).pipe(spannedWithoutErrorText(queue));
