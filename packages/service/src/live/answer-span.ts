import type { SealedLiveQueryWire } from "@repo/features/live-wire";
import { Effect } from "effect";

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
  MOVED: "moved",
  FIRST_PAGE_HELD: "first_page_held",
  WITHHELD_HELD: "withheld_held",
} as const;

export type WholeReason = (typeof WHOLE_REASON)[keyof typeof WHOLE_REASON];

export const answerSpanAnnotated = (
  queries: Readonly<Record<string, SealedLiveQueryWire>>,
): Effect.Effect<void> =>
  Effect.currentSpan.pipe(
    Effect.flatMap((span) =>
      Effect.sync(() => {
        if (!span.sampled) return;
        const carried = Object.values(queries).filter(({ rows }) => rows !== undefined);

        span.attribute(
          LIVE_ANSWER_ATTRIBUTE.ROWS,
          carried.reduce((total, { rows }) => total + (rows?.length ?? 0), 0),
        );

        if (carried.length === 0) return;
        span.attribute(
          LIVE_ANSWER_ATTRIBUTE.BYTES,
          carried.reduce((total, { rows }) => total + Buffer.byteLength(JSON.stringify(rows)), 0),
        );
        span.attribute(
          LIVE_ANSWER_ATTRIBUTE.WHOLE,
          carried.some(({ sync }) => sync?.past === undefined),
        );
      }),
    ),
    Effect.ignore,
  );
