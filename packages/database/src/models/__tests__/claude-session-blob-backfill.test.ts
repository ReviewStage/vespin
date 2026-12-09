import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { getTestDB } from "../../testing/index.js";
import {
  leaseSessionBlobBackfill,
  settleSessionBlobBackfill,
} from "../claude-session-blob-backfill.js";

it.layer(getTestDB())("the session entry backfill's cursor", (it) => {
  it.effect("is leased to one sweep at a time, and settled where that sweep reached", () =>
    Effect.gen(function* () {
      const first = yield* leaseSessionBlobBackfill(60_000);
      const meanwhile = yield* leaseSessionBlobBackfill(60_000);
      yield* settleSessionBlobBackfill(Option.getOrElse(first, () => 0) + 50_000);
      const next = yield* leaseSessionBlobBackfill(60_000);

      assert.deepEqual(
        [first, meanwhile, next],
        [Option.some(0), Option.none(), Option.some(50_000)],
      );
    }),
  );
});
