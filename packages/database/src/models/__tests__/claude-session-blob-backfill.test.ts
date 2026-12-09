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
      yield* settleSessionBlobBackfill(first, {
        after: 50_000,
        pass: SESSION_BLOB_BACKFILL_PASS.RECHECK,
        passed: [7, 9],
      });
      const next = yield* leased(60_000);
      yield* settleSessionBlobBackfill(next, {
        after: 0,
        pass: SESSION_BLOB_BACKFILL_PASS.WALK,
        passed: [],
      });

      assert.deepEqual(
        {
          first: [first.after, first.pass, first.passed],
          meanwhile,
          next: [next.after, next.pass, next.passed],
        },
        {
          first: [0, SESSION_BLOB_BACKFILL_PASS.WALK, []],
          meanwhile: Option.none(),
          next: [50_000, SESSION_BLOB_BACKFILL_PASS.RECHECK, [7, 9]],
        },
      );
    }),
  );

  it.effect("ignores the settle of a sweep whose lease ran out and was taken", () =>
    Effect.gen(function* () {
      const stale = yield* leased(-1);
      const taken = yield* leased(60_000);
      yield* settleSessionBlobBackfill(stale, {
        after: 1,
        pass: SESSION_BLOB_BACKFILL_PASS.DONE,
        passed: [],
      });
      const meanwhile = yield* leaseSessionBlobBackfill(60_000);
      yield* settleSessionBlobBackfill(taken, taken);
      const after = yield* leased(60_000);

      assert.deepEqual(
        { meanwhile, after: [after.after, after.pass] },
        { meanwhile: Option.none(), after: [taken.after, taken.pass] },
      );
    }),
  );
});
