import {
  PRODUCT_CATCHUP_FALLBACK_REASON,
  type ProductCatchupFallbackReason,
} from "@repo/features/analytics";
import type { SlicedLiveRows } from "@repo/features/live-read";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { SyncTelemetry } from "@repo/sync";
import { Effect, type Schema } from "effect";
import { CatchupFallbacks } from "./catchup-fallbacks.js";
import {
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  restarting,
  type SealedRead,
  type SyncStanding,
} from "./live-follow.js";
import {
  CURSOR_DROP,
  type CursorDrop,
  LIVE_READ_METRIC,
  liveReadMetricName,
} from "./live-read-metrics.js";

const WHOLE = "";

const FALLBACK_OF_DROP = {
  [CURSOR_DROP.LIST_REPLACED]: PRODUCT_CATCHUP_FALLBACK_REASON.LIST_REPLACED,
  [CURSOR_DROP.UNANSWERED]: PRODUCT_CATCHUP_FALLBACK_REASON.UNANSWERED,
  [CURSOR_DROP.SIGNED_OUT]: undefined,
  [CURSOR_DROP.ROWS_REFUSED]: PRODUCT_CATCHUP_FALLBACK_REASON.ROWS_REFUSED,
  [CURSOR_DROP.BROKEN]: PRODUCT_CATCHUP_FALLBACK_REASON.BROKEN,
} as const satisfies Record<CursorDrop, ProductCatchupFallbackReason | undefined>;

export interface DeltaCursor {
  readonly get: () => string | undefined;
  readonly set: (sync: string) => void;
  readonly drop: () => void;
}

interface FollowedDelta<Part extends string, Rows, Drawn> {
  readonly drawnIn: () => Drawn;
  readonly cursor: DeltaCursor;
  readonly ask: (
    sync: string,
    drawn: Drawn,
  ) => Effect.Effect<SealedRead<Part> | { readonly failure: string }>;
  readonly rows: Schema.Decoder<Rows> | SlicedLiveRows<Rows>;
  readonly take: (
    rows: Rows,
    standing: SyncStanding | undefined,
    drawn: Drawn,
  ) => Effect.Effect<boolean>;
  readonly unanswered?: () => void;
}

export function followedDelta<Part extends string, Rows, Drawn>({
  drawnIn,
  cursor,
  ask,
  rows,
  take,
  unanswered,
}: FollowedDelta<Part, Rows, Drawn>): Effect.Effect<void> {
  let drawn = drawnIn();
  let askedWhole = false;
  const read = liveReadMetricName(rows);

  const drop = (reason: CursorDrop): Effect.Effect<void> =>
    Effect.gen(function* () {
      const telemetry = yield* SyncTelemetry;
      const countFallback = yield* CatchupFallbacks;

      if (cursor.get() !== undefined) {
        telemetry.count(LIVE_READ_METRIC.CURSOR_DROPS, 1, { read, reason });
        const fallback = FALLBACK_OF_DROP[reason];

        if (fallback !== undefined) countFallback(fallback);
      }

      cursor.drop();
    });

  const asked = (sync: string): Effect.Effect<SealedRead<Part> | LiveFailure> =>
    Effect.gen(function* () {
      const now = drawnIn();

      if (now !== drawn) yield* drop(CURSOR_DROP.LIST_REPLACED);
      drawn = now;

      askedWhole = cursor.get() === undefined;
      const sealed = yield* askedWhole ? ask(WHOLE, now) : ask(sync, now);

      if (!("failure" in sealed)) return sealed;
      const gone = sealed.failure === LIVE_SIGNED_OUT.failure;
      yield* drop(gone ? CURSOR_DROP.SIGNED_OUT : CURSOR_DROP.UNANSWERED);

      return { failure: sealed.failure, gone };
    });

  const taken = (carried: Rows, standing: SyncStanding | undefined) =>
    Effect.suspend(() => {
      if (drawnIn() !== drawn) return Effect.void;
      const stood = cursor.get();

      return Effect.flatMap(take(carried, standing, drawn), (resumes) => {
        if (!resumes) return drop(CURSOR_DROP.ROWS_REFUSED);

        if (standing !== undefined && standing.next !== "" && cursor.get() === stood) {
          cursor.set(standing.next);
        }

        return Effect.void;
      });
    });

  const attempt = Effect.gen(function* () {
    const first = yield* firstRead(asked(cursor.get() ?? WHOLE));

    if ("failure" in first) {
      unanswered?.();

      return first.gone !== true;
    }

    const countFallback = yield* CatchupFallbacks;

    return yield* followTakingRows(
      { poll: (_after, _cursor, sync) => asked(sync ?? WHOLE) },
      first,
      rows,
      taken,
    ).pipe(
      Effect.provideService(CatchupFallbacks, (reason) => {
        const countedAsDropped =
          askedWhole && reason === PRODUCT_CATCHUP_FALLBACK_REASON.ANSWERED_WHOLE;

        if (!countedAsDropped) countFallback(reason);
      }),
      Effect.as(false),
      Effect.catch((broken) => Effect.as(drop(CURSOR_DROP.BROKEN), broken.reason !== LIVE_GONE)),
    );
  });

  return restarting(attempt);
}
