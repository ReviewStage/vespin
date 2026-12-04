import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { getTestDB } from "../../testing/index.js";
import {
  armDueCheck,
  type DueCheck,
  type DueCheckKind,
  DueCheckListener,
  transactionArmingDueChecks,
} from "../due-checks.js";

// SAFETY: no kind stands in the set yet, and the listener here records a check without reading its kind.
const CHECK: DueCheck = { kind: "test-deadline" as DueCheckKind, id: "row-1", dueAt: 60_000 };

const heard: DueCheck[] = [];

const listening = Layer.succeed(DueCheckListener, {
  heard: (check) => Effect.sync(() => void heard.push(check)),
});

it.layer(Layer.merge(getTestDB(), listening))("a due check armed in a transaction", (it) => {
  it.effect("is told once the transaction commits, not while it is open", () =>
    Effect.gen(function* () {
      heard.length = 0;

      const whileOpen = yield* transactionArmingDueChecks(
        Effect.gen(function* () {
          yield* armDueCheck(CHECK);

          return [...heard];
        }),
      );

      assert.deepEqual(whileOpen, []);
      assert.deepEqual(heard, [CHECK]);
    }),
  );

  it.effect("is never told when the transaction rolls back", () =>
    Effect.gen(function* () {
      heard.length = 0;

      yield* Effect.flip(
        transactionArmingDueChecks(Effect.andThen(armDueCheck(CHECK), Effect.fail("refused"))),
      );

      assert.deepEqual(heard, []);
    }),
  );
});
