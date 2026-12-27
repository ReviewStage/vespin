import type { SlicedLiveRows } from "@repo/features/live-read";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, type Schema } from "effect";
import {
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  restarting,
  type SealedRead,
  type SyncStanding,
} from "./live-follow.js";

const WHOLE = "";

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

  const asked = (sync: string): Effect.Effect<SealedRead<Part> | LiveFailure> =>
    Effect.suspend(() => {
      const now = drawnIn();

      if (now !== drawn) cursor.drop();
      drawn = now;

      const answer = cursor.get() === undefined ? ask(WHOLE, now) : ask(sync, now);

      return Effect.map(answer, (sealed) => {
        if (!("failure" in sealed)) return sealed;
        cursor.drop();

        return { failure: sealed.failure, gone: sealed.failure === LIVE_SIGNED_OUT.failure };
      });
    });

  const taken = (carried: Rows, standing: SyncStanding | undefined) =>
    Effect.suspend(() => {
      if (drawnIn() !== drawn) return Effect.void;
      const stood = cursor.get();

      return Effect.map(take(carried, standing, drawn), (resumes) => {
        if (!resumes) cursor.drop();
        else if (standing !== undefined && standing.next !== "" && cursor.get() === stood) {
          cursor.set(standing.next);
        }
      });
    });

  const attempt = Effect.gen(function* () {
    const first = yield* firstRead(asked(cursor.get() ?? WHOLE));

    if ("failure" in first) {
      unanswered?.();

      return first.gone !== true;
    }

    return yield* followTakingRows(
      { poll: (_after, _cursor, sync) => asked(sync ?? WHOLE) },
      first,
      rows,
      taken,
    ).pipe(
      Effect.as(false),
      Effect.catch((broken) =>
        Effect.sync(() => {
          cursor.drop();

          return broken.reason !== LIVE_GONE;
        }),
      ),
    );
  });

  return restarting(attempt);
}
