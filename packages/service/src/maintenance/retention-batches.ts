import { Clock, Duration, Effect } from "effect";
import { RETENTION } from "./maintenance-bounds.js";

export interface RetentionBounds {
  readonly rowsPerBatch: number;
  readonly rowsPerRun: number;
  readonly budget: Duration.Duration;
}

export const deletedInBatches = Effect.fnUntraced(function* <E, R>(
  batch: (limit: number) => Effect.Effect<number, E, R>,
  bounds: RetentionBounds,
): Effect.fn.Return<number, E, R> {
  const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(bounds.budget);
  let deleted = 0;

  while (deleted < bounds.rowsPerRun && (yield* Clock.currentTimeMillis) < until) {
    const rows = yield* batch(Math.min(bounds.rowsPerBatch, bounds.rowsPerRun - deleted));

    if (rows === 0) break;
    deleted += rows;
    yield* Effect.sleep(RETENTION.BATCH_PAUSE);
  }

  return deleted;
});
