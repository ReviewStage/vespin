import { hostedContract } from "@repo/features/contract";
import { LIVE_MODE, type SlicedLiveRows } from "@repo/features/live-read";
import { defineMetric, METRIC_KIND, METRIC_UNIT } from "@repo/sync";
import { type Schema, SchemaAST, Struct } from "effect";

const UNLISTED_READ = "unlisted";

const LIVE_READ_NAMES = [...Struct.keys(hostedContract.live), UNLISTED_READ] as const;

export type LiveReadMetricName = (typeof LIVE_READ_NAMES)[number];

export const CATCH_UP_CAUSE = {
  OPENING: "opening",
  FAILURE: "failure",
  STALL: "stall",
} as const;

export type CatchUpCause = (typeof CATCH_UP_CAUSE)[keyof typeof CATCH_UP_CAUSE];

export const CURSOR_DROP = {
  LIST_REPLACED: "list_replaced",
  UNANSWERED: "unanswered",
  SIGNED_OUT: "signed_out",
  ROWS_REFUSED: "rows_refused",
  BROKEN: "broken",
} as const;

export type CursorDrop = (typeof CURSOR_DROP)[keyof typeof CURSOR_DROP];

const CATCH_UP_ATTRIBUTES = {
  read: LIVE_READ_NAMES,
  mode: Struct.keys(LIVE_MODE).map((mode) => LIVE_MODE[mode]),
  cause: Struct.keys(CATCH_UP_CAUSE).map((cause) => CATCH_UP_CAUSE[cause]),
};

export const LIVE_READ_METRIC = {
  CATCH_UPS: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.read.catch_ups",
    attributes: CATCH_UP_ATTRIBUTES,
  }),
  CATCH_UP_DURATION: defineMetric({
    kind: METRIC_KIND.DISTRIBUTION,
    name: "sync.read.catch_up_duration",
    unit: METRIC_UNIT.MILLISECOND,
    attributes: CATCH_UP_ATTRIBUTES,
  }),
  CATCH_UP_ROWS: defineMetric({
    kind: METRIC_KIND.DISTRIBUTION,
    name: "sync.read.catch_up_rows",
    attributes: CATCH_UP_ATTRIBUTES,
  }),
  STARTED_OVER: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.read.started_over",
    attributes: { read: LIVE_READ_NAMES },
  }),
  STALL_RESETS: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.read.stall_resets",
    attributes: { read: LIVE_READ_NAMES },
  }),
  OFFLINE_DURATION: defineMetric({
    kind: METRIC_KIND.DISTRIBUTION,
    name: "sync.read.offline_duration",
    unit: METRIC_UNIT.MILLISECOND,
    attributes: { read: LIVE_READ_NAMES },
  }),
  CURSOR_DROPS: defineMetric({
    kind: METRIC_KIND.COUNTER,
    name: "sync.read.cursor_drops",
    attributes: {
      read: LIVE_READ_NAMES,
      reason: Struct.keys(CURSOR_DROP).map((reason) => CURSOR_DROP[reason]),
    },
  }),
};

export function liveReadMetricName(
  rows: Schema.Decoder<unknown> | SlicedLiveRows<unknown>,
): LiveReadMetricName {
  const name = "decodeInSlices" in rows ? rows.name : SchemaAST.resolveTitle(rows.ast);

  return LIVE_READ_NAMES.find((listed) => listed === name) ?? UNLISTED_READ;
}
