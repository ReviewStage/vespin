/**
 * answer-span.ts -- what a live read's answer carried, said on the span the read is answered under: how many rows, their bytes, and whether they were the read's whole, never a row, an id, or a txid.
 *
 * Every live read runs under its procedure's span (`live.<name>`), but a
 * whole read and a held poll answered with nothing moved stand alike there
 * by name and length alone, so a slow first read can't be told from a poll
 * that waited. These attributes tell them apart. They're said only on a span
 * Sentry samples (`observability/sentry.ts`'s `tracesSampler`), since
 * measuring an answer's bytes writes its rows out as text.
 */

import type { SealedLiveQueryWire } from "@repo/features/live-wire";
import { Effect } from "effect";

/** The attributes an answer's span carries. */
export const LIVE_ANSWER_ATTRIBUTE = {
  ROWS: "live.answer.rows",
  BYTES: "live.answer.bytes",
  WHOLE: "live.answer.whole",
  /** Why a read followed by sync id was answered whole (`WHOLE_REASON`), on its procedure's span. */
  WHOLE_BECAUSE: "live.answer.whole_because",
  /** Which app asked (`client-identity.ts`'s platform), beside why it was answered whole. */
  CLIENT: "live.client",
  /** Whether the read answered whole was a held poll (past a sync id or a digest), beside why it was answered whole. */
  HELD: "live.answer.held",
  /**
   * How many transaction ids the settled id stood behind one past the newest to end as a
   * read asked with no sync id was answered (`SyncStanding.behind`): near
   * none where the host asked around a stall nothing held, and many where a
   * long transaction held the settled id back.
   */
  SETTLED_BEHIND: "live.answer.settled_behind",
} as const;

/**
 * Why a read followed by sync id was answered whole rather than past the
 * reader's id: it named none, as a launch with nothing kept or a page load
 * does; it was asked with no sync id at all and answered as a snapshot, as
 * a host asks around a sync id that stalled (`SYNC_STALL`); its id stood
 * past the settled one, or below the oldest the log kept, or more than the
 * log carries in one answer behind; its admission to the rows moved; a row
 * of a read answered whole on every move moved (`WHOLE_ON_MOVE`); or it
 * may hold a first page taken for the whole answer, or a row its read
 * withholds from it since.
 */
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

/**
 * The span the answer is read under, annotated with the rows its parts
 * carry, their bytes as JSON text, and whether any part answered its rows
 * whole rather than past a sync id; a held poll that ended unmoved carries
 * no rows, and says so. Nothing where no span stands or Sentry drops it.
 */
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
