import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { getTestDB } from "../../testing/index.js";
import {
  leaseSessionBlobBackfill,
  SESSION_BLOB_BACKFILL_PASS,
  settleSessionBlobBackfill,
} from "../claude-session-blob-backfill.js";

const leased = (leaseMs: number) =>
  Effect.flatMap(leaseSessionBlobBackfill(leaseMs), (lease) =>
    Option.isSome(lease) ? Effect.succeed(lease.value) : Effect.die("the cursor was held"),
  );

it.layer(getTestDB())("the session entry backfill's cursor", (it) => {
  it.effect("is leased to one sweep at a time, and settled where that sweep reached", () =>
    Effect.gen(function* () {
      const first = yield* leased(60_000);
      const meanwhile = yield* leaseSessionBlobBackfill(60_000);
      yield* settleSessionBlobBackfill(first, 50_000, SESSION_BLOB_BACKFILL_PASS.RECHECK);
      const next = yield* leased(60_000);
      yield* settleSessionBlobBackfill(next, 0, SESSION_BLOB_BACKFILL_PASS.WALK);

      assert.deepEqual(
        { first: [first.after, first.pass], meanwhile, next: [next.after, next.pass] },
        {
          first: [0, SESSION_BLOB_BACKFILL_PASS.WALK],
          meanwhile: Option.none(),
          next: [50_000, SESSION_BLOB_BACKFILL_PASS.RECHECK],
        },
      );
    }),
  );

  it.effect("ignores the settle of a sweep whose lease ran out and was taken", () =>
    Effect.gen(function* () {
      const stale = yield* leased(0);
      const taken = yield* leased(60_000);
      yield* settleSessionBlobBackfill(stale, 1, SESSION_BLOB_BACKFILL_PASS.DONE);
      const meanwhile = yield* leaseSessionBlobBackfill(60_000);
      yield* settleSessionBlobBackfill(taken, taken.after, taken.pass);
      const after = yield* leased(60_000);

      assert.deepEqual(
        { meanwhile, after: [after.after, after.pass] },
        { meanwhile: Option.none(), after: [taken.after, taken.pass] },
      );
    }),
  );
});
