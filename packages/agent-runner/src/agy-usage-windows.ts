import { Option, Schema } from "effect";
import type { GeminiQuotaWindow } from "./protocol.js";

export const AGY_USAGE_ARGS = ["usage", "--json"] as const;

const GEMINI_GROUP = /gemini/i;

const FULL_PERCENT = 100;

const SECONDS_PER_MINUTE = 60;

const UNIT_MINUTES: ReadonlyMap<string, number> = new Map([
  ["h", 60],
  ["hr", 60],
  ["hour", 60],
  ["d", 24 * 60],
  ["day", 24 * 60],
  ["w", 7 * 24 * 60],
  ["week", 7 * 24 * 60],
]);

const NAMED_MINUTES: ReadonlyMap<string, number> = new Map([
  ["hourly", 60],
  ["daily", 24 * 60],
  ["weekly", 7 * 24 * 60],
]);

const WINDOW_SECONDS = /^(\d+(?:\.\d+)?)s$/u;

const WINDOW_SPAN = /\b(\d+)\s*-?\s*(hour|hr|h|day|d|week|w)s?\b/iu;

const WINDOW_NAMED = /\b(hourly|daily|weekly)\b/iu;

const BucketSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  window: Schema.optionalKey(Schema.String),
  disabled: Schema.optionalKey(Schema.Boolean),
  remaining_fraction: Schema.optionalKey(Schema.Number),
  reset_time: Schema.optionalKey(Schema.String),
});

type Bucket = typeof BucketSchema.Type;

const GroupSchema = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  buckets: Schema.Array(Schema.Json),
});

const SummarySchema = Schema.Struct({ groups: Schema.Array(Schema.Json) });

type Summary = typeof SummarySchema.Type;

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));
const decodeSummary = Schema.decodeUnknownOption(SummarySchema);
const decodeGroup = Schema.decodeUnknownOption(GroupSchema);
const decodeBucket = Schema.decodeUnknownOption(BucketSchema);
const decodeRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Json));

function windowMinsIn(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const words = text.trim();
  const seconds = WINDOW_SECONDS.exec(words)?.[1];

  if (seconds !== undefined) return Math.round(Number(seconds) / SECONDS_PER_MINUTE);
  const span = WINDOW_SPAN.exec(words);
  const unit = UNIT_MINUTES.get(span?.[2]?.toLowerCase() ?? "");

  if (span?.[1] !== undefined && unit !== undefined) return Number(span[1]) * unit;

  return NAMED_MINUTES.get(WINDOW_NAMED.exec(words)?.[1]?.toLowerCase() ?? "");
}

function bucketWindowMins(bucket: Bucket): number | undefined {
  const mins = [bucket.window, bucket.name, bucket.id]
    .map(windowMinsIn)
    .find((each) => each !== undefined);

  return mins === undefined || mins <= 0 ? undefined : mins;
}

function resetOf(bucket: Bucket): number | undefined {
  const at = bucket.reset_time === undefined ? Number.NaN : Date.parse(bucket.reset_time);

  return Number.isFinite(at) ? at : undefined;
}

function bucketWindow(model: string | undefined, raw: Schema.Json): readonly GeminiQuotaWindow[] {
  const bucket = Option.getOrUndefined(decodeBucket(raw));
  const fraction = bucket?.remaining_fraction;

  if (bucket === undefined || bucket.disabled === true || fraction === undefined) return [];

  if (!Number.isFinite(fraction)) return [];
  const windowMins = bucketWindowMins(bucket);

  if (windowMins === undefined) return [];
  const usedPercent = Math.min(FULL_PERCENT, Math.max(0, (1 - fraction) * FULL_PERCENT));
  const resetsAt = resetOf(bucket);

  return [
    {
      usedPercent,
      windowMins,
      ...(model === undefined ? undefined : { model }),
      ...(resetsAt === undefined ? undefined : { resetsAt }),
    },
  ];
}

function groupWindows(raw: Schema.Json): readonly GeminiQuotaWindow[] {
  const group = Option.getOrUndefined(decodeGroup(raw));

  if (group === undefined) return [];
  const named = group.name?.trim();
  const model = named === undefined || named === "" ? undefined : named;

  return group.buckets.flatMap((bucket) => bucketWindow(model, bucket));
}

function summaryOf(value: Schema.Json | undefined): Summary | undefined {
  const top = Option.getOrUndefined(decodeSummary(value));

  if (top !== undefined) return top;

  return Object.values(Option.getOrElse(decodeRecord(value), () => ({})))
    .map((inner) => Option.getOrUndefined(decodeSummary(inner)))
    .find((inner) => inner !== undefined);
}

function jsonIn(output: string): Schema.Json | undefined {
  const whole = decodeJson(output.trim());

  if (Option.isSome(whole)) return whole.value;
  const from = output.indexOf("{");
  const to = output.lastIndexOf("}");

  return from < 0 || to <= from
    ? undefined
    : Option.getOrUndefined(decodeJson(output.slice(from, to + 1)));
}

export function agyUsageWindows(output: string): readonly GeminiQuotaWindow[] | undefined {
  const summary = summaryOf(jsonIn(output));

  return summary?.groups.flatMap(groupWindows);
}

export function isGeminiWindow(window: { readonly model?: string | undefined }): boolean {
  return window.model === undefined || GEMINI_GROUP.test(window.model);
}
