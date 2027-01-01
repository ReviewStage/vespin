import { Clock, Effect } from "effect";
import type { QueuedEntry } from "./entity-pool.js";
import {
  defineMetric,
  METRIC_KIND,
  METRIC_UNIT,
  type Metric,
  type SyncTelemetrySink,
} from "./telemetry.js";
import { countedWriteName, QUEUED_WRITE_NAMES, UNLISTED_WRITE } from "./write-name.js";

export const DEAD_LETTER = {
  REFUSED: "refused",
  LAPSED: "lapsed",
  OVERFLOW: "overflow",
} as const;

export type DeadLetter = (typeof DEAD_LETTER)[keyof typeof DEAD_LETTER];

const BY_WRITE = { write: [...QUEUED_WRITE_NAMES, UNLISTED_WRITE] } as const;

const BY_DEAD_LETTER = { ...BY_WRITE, reason: Object.values(DEAD_LETTER) } as const;

const ENQUEUE_TO_SEND = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "sync.outbox.enqueue_to_send",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: BY_WRITE,
});

const SEND_TO_ACK = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "sync.outbox.send_to_ack",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: BY_WRITE,
});

const ACK_TO_RECONCILE = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "sync.outbox.ack_to_reconcile",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: BY_WRITE,
});

const DEPTH = defineMetric({
  kind: METRIC_KIND.GAUGE,
  name: "sync.outbox.depth",
  attributes: {},
});

const RETRIES = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.outbox.retries",
  attributes: BY_WRITE,
});

const COALESCED = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.outbox.coalesced",
  attributes: BY_WRITE,
});

const DEAD_LETTERS = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.outbox.dead_letters",
  attributes: BY_DEAD_LETTER,
});

const DEAD_LETTER_AGE = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "sync.outbox.dead_letter_age",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: BY_DEAD_LETTER,
});

export interface WriteTiming {
  readonly sending: (again: boolean) => Effect.Effect<void>;
  readonly acked: Effect.Effect<void>;
  readonly reconciled: Effect.Effect<void>;
}

const UNTIMED: WriteTiming = {
  sending: () => Effect.void,
  acked: Effect.void,
  reconciled: Effect.void,
};

export function writeTiming(
  telemetry: SyncTelemetrySink,
  name: string | undefined,
  enqueuedAt: bigint | undefined,
): WriteTiming {
  if (name === undefined) return UNTIMED;
  const attributes = { write: countedWriteName(name) };
  let sentAt: bigint | undefined;
  let ackedAt: bigint | undefined;

  const took = (
    stage: Metric<typeof METRIC_KIND.DISTRIBUTION, typeof BY_WRITE>,
    from: bigint | undefined,
    to: bigint | undefined,
  ) => {
    if (from === undefined || to === undefined) return;
    telemetry.distribution(stage, Number(to - from) / 1_000_000, attributes);
  };

  return {
    sending: (again) =>
      Effect.map(Clock.monotonicTimeNanos, (now) => {
        sentAt = now;

        if (again) telemetry.count(RETRIES, 1, attributes);
      }),
    acked: Effect.map(Clock.monotonicTimeNanos, (now) => {
      ackedAt = now;
      took(ENQUEUE_TO_SEND, enqueuedAt, sentAt);
      took(SEND_TO_ACK, sentAt, now);
    }),
    reconciled: Effect.map(Clock.monotonicTimeNanos, (now) => took(ACK_TO_RECONCILE, ackedAt, now)),
  };
}

export function depthMoved(telemetry: SyncTelemetrySink, depth: number): void {
  telemetry.gauge(DEPTH, depth, {});
}

export function writeCoalesced(telemetry: SyncTelemetrySink, name: string): void {
  telemetry.count(COALESCED, 1, { write: countedWriteName(name) });
}

export function deadLettered(
  telemetry: SyncTelemetrySink,
  { name, laidAt }: Pick<QueuedEntry, "name" | "laidAt">,
  reason: DeadLetter,
): Effect.Effect<void> {
  return Effect.map(Clock.currentTimeMillis, (now) => {
    const attributes = { write: countedWriteName(name), reason };
    telemetry.count(DEAD_LETTERS, 1, attributes);
    telemetry.distribution(DEAD_LETTER_AGE, now - laidAt, attributes);
  });
}
