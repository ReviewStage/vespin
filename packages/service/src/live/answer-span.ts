import type { SealedLiveQueryWire } from "@repo/features/live-wire";
import * as Sentry from "@sentry/effect";
import { Clock, Duration, Effect } from "effect";

export const LIVE_ANSWER_ATTRIBUTE = {
  ROWS: "live.answer.rows",
  BYTES: "live.answer.bytes",
  WHOLE: "live.answer.whole",
  WHOLE_BECAUSE: "live.answer.whole_because",
  CLIENT: "live.client",
  HELD: "live.answer.held",
  SETTLED_BEHIND: "live.answer.settled_behind",
} as const;

export const WHOLE_REASON = {
  NO_SYNC: "no_sync",
  ASKED_WITHOUT_SYNC: "asked_without_sync",
  PAST_SETTLED: "past_settled",
  BELOW_LOG: "below_log",
  TOO_FAR_BEHIND: "too_far_behind",
  ADMISSION_MOVED: "admission_moved",
  WITHHELD_HELD: "withheld_held",
} as const;

export type WholeReason = (typeof WHOLE_REASON)[keyof typeof WHOLE_REASON];

const ANSWER_METRIC = {
  MILLIS: "app.live.answer_ms",
  ROWS: "app.live.answer_rows",
  BYTES: "app.live.answer_bytes",
} as const;

export const MEASURED_READ = {
  MESSAGES: "messages",
  INBOX_ITEMS: "inbox-items",
  AGENT_TRANSCRIPT: "agent-transcript",
} as const;

export type MeasuredRead = (typeof MEASURED_READ)[keyof typeof MEASURED_READ];

type Answered = Readonly<Record<string, SealedLiveQueryWire>>;

interface AnswerSize {
  readonly rows: number;
  readonly bytes: number | undefined;
  readonly whole: boolean;
}

function sizeOf(queries: Answered): AnswerSize {
  const carried = Object.values(queries).filter(({ rows }) => rows !== undefined);

  return {
    rows: carried.reduce((total, { rows }) => total + (rows?.length ?? 0), 0),
    bytes:
      carried.length === 0
        ? undefined
        : carried.reduce((total, { rows }) => total + Buffer.byteLength(JSON.stringify(rows)), 0),
    whole: carried.some(({ sync }) => sync?.past === undefined),
  };
}

const spanAnnotated = ({ rows, bytes, whole }: AnswerSize): Effect.Effect<void> =>
  Effect.currentSpan.pipe(
    Effect.flatMap((span) =>
      Effect.sync(() => {
        if (!span.sampled) return;
        span.attribute(LIVE_ANSWER_ATTRIBUTE.ROWS, rows);

        if (bytes === undefined) return;
        span.attribute(LIVE_ANSWER_ATTRIBUTE.BYTES, bytes);
        span.attribute(LIVE_ANSWER_ATTRIBUTE.WHOLE, whole);
      }),
    ),
    Effect.ignore,
  );

export const answerMeasured = (read: MeasuredRead) => ({
  woken: (heardAt: bigint): Effect.Effect<void> =>
    Effect.map(Clock.monotonicTimeNanos, (now) => {
      Sentry.metrics.distribution(
        ANSWER_METRIC.MILLIS,
        Duration.toMillis(Duration.nanos(now - heardAt)),
        { unit: "millisecond", attributes: { read } },
      );
    }),
  answered: (queries: Answered): Effect.Effect<AnswerSize> =>
    Effect.suspend(() => {
      const size = sizeOf(queries);
      const attributes = { read };
      Sentry.metrics.distribution(ANSWER_METRIC.ROWS, size.rows, { attributes });

      if (size.bytes !== undefined) {
        Sentry.metrics.distribution(ANSWER_METRIC.BYTES, size.bytes, { unit: "byte", attributes });
      }

      return Effect.as(spanAnnotated(size), size);
    }),
});
