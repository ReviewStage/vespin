import {
  type CountedRowKind,
  STORED_ROW_KINDS,
  UNLISTED_ROW_KIND,
  UNSTORED_ROW_KIND,
} from "./row-kind-name.js";
import { defineMetric, METRIC_KIND, type SyncTelemetrySink } from "./telemetry.js";

export const POOL_SNAPSHOT = { PERIODIC: "periodic", MEMORY_WARNING: "memory_warning" } as const;

type PoolSnapshot = (typeof POOL_SNAPSHOT)[keyof typeof POOL_SNAPSHOT];

export const EVICTION_REASON = { BUDGET: "budget", MEMORY_WARNING: "memory_warning" } as const;

export type EvictionReason = (typeof EVICTION_REASON)[keyof typeof EVICTION_REASON];

export const EVICTION_OUTCOME = { EVICTED: "evicted", NOT_IDLE: "skipped_not_idle" } as const;

type EvictionOutcome = (typeof EVICTION_OUTCOME)[keyof typeof EVICTION_OUTCOME];

const DISK_LOOKUP = { HIT: "hit", MISS: "miss", UNREAD: "unread" } as const;

const BY_KIND = { kind: [...STORED_ROW_KINDS, UNLISTED_ROW_KIND, UNSTORED_ROW_KIND] } as const;

const ROWS = defineMetric({
  kind: METRIC_KIND.GAUGE,
  name: "sync.pool.rows",
  attributes: { ...BY_KIND, snapshot: Object.values(POOL_SNAPSHOT) },
});

const EVICTIONS = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.pool.evictions",
  attributes: {
    ...BY_KIND,
    reason: Object.values(EVICTION_REASON),
    outcome: Object.values(EVICTION_OUTCOME),
  },
});

const DISK_LOOKUPS = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "sync.pool.disk_lookups",
  attributes: { ...BY_KIND, outcome: Object.values(DISK_LOOKUP) },
});

export function rowsHeld(
  telemetry: SyncTelemetrySink,
  held: readonly { readonly kind: CountedRowKind; readonly rows: number }[],
  snapshot: PoolSnapshot,
): void {
  const byKind = new Map<CountedRowKind, number>();

  for (const { kind, rows } of held) byKind.set(kind, (byKind.get(kind) ?? 0) + rows);

  for (const [kind, rows] of byKind) telemetry.gauge(ROWS, rows, { kind, snapshot });
}

export function kindEvicted(
  telemetry: SyncTelemetrySink,
  kind: CountedRowKind,
  reason: EvictionReason,
  outcome: EvictionOutcome,
): void {
  telemetry.count(EVICTIONS, 1, { kind, reason, outcome });
}

export function diskLookedUp(
  telemetry: SyncTelemetrySink,
  kind: CountedRowKind,
  asked: number,
  found: number | undefined,
): void {
  if (found === undefined) {
    telemetry.count(DISK_LOOKUPS, asked, { kind, outcome: DISK_LOOKUP.UNREAD });

    return;
  }

  if (found > 0) telemetry.count(DISK_LOOKUPS, found, { kind, outcome: DISK_LOOKUP.HIT });

  if (found < asked)
    telemetry.count(DISK_LOOKUPS, asked - found, { kind, outcome: DISK_LOOKUP.MISS });
}
