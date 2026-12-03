// held-kept.test.ts -- a read keyed by two ids kept by the first, its answers under it by the second: each kept beside the others, the earliest let go past its bound, and one forgotten alone.
import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { heldKeptDrawnWhen, keptNested } from "./held-kept.js";
import { memoryKept } from "./testing/memory-kept.js";

interface ButtonKey {
  readonly agentId: string;
  readonly buttonId: string;
}

it.effect(
  "a nested read keeps each answer under its outer id beside the others, lets the earliest go past its bound, and forgets one alone",
  () =>
    Effect.gen(function* () {
      const kept = keptNested(memoryKept(), {
        read: "buttons",
        version: 1,
        entries: 10,
        each: 2,
        outerOf: (key: ButtonKey) => key.agentId,
        innerOf: (key: ButtonKey) => key.buttonId,
        schema: Schema.String,
      });

      const one = { agentId: "agent-1", buttonId: "b1" };
      const two = { agentId: "agent-1", buttonId: "b2" };
      const three = { agentId: "agent-1", buttonId: "b3" };
      const other = { agentId: "agent-2", buttonId: "b1" };

      yield* kept.keep(one, "Approve");
      yield* kept.keep(two, "Reject");
      yield* kept.keep(other, "Elsewhere");
      assert.equal(yield* kept.loaded(one), "Approve");
      assert.equal(yield* kept.loaded(two), "Reject");
      assert.equal(yield* kept.loaded(other), "Elsewhere", "another agent's button of the same id");

      yield* kept.keep(three, "Later");
      assert.equal(yield* kept.loaded(one), undefined, "the earliest goes past the bound of two");

      yield* kept.forget(two);
      assert.equal(yield* kept.loaded(two), undefined);
      assert.equal(yield* kept.loaded(three), "Later", "a forget lets go of its answer alone");
    }),
);

it.effect("a nested read keeps each answer beside the others while its store draws nothing", () =>
  Effect.gen(function* () {
    let drawn = false;
    const store = heldKeptDrawnWhen(memoryKept(), () => drawn);

    const kept = keptNested(store, {
      read: "buttons",
      version: 1,
      entries: 10,
      each: 5,
      outerOf: (key: ButtonKey) => key.agentId,
      innerOf: (key: ButtonKey) => key.buttonId,
      schema: Schema.String,
    });

    const one = { agentId: "agent-1", buttonId: "b1" };
    const two = { agentId: "agent-1", buttonId: "b2" };
    yield* kept.keep(one, "Approve");
    yield* kept.keep(two, "Reject");

    drawn = true;
    assert.equal(yield* kept.loaded(one), "Approve", "the second keep left the first standing");
    assert.equal(yield* kept.loaded(two), "Reject");
  }),
);
