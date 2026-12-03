// held-kept.test.ts -- a read keyed by two ids kept by the first, its answers under it by the second: each kept beside the others, the earliest let go past its bound, one past its room left unkept, and one forgotten alone.
import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Schema, Stream } from "effect";
import { heldKeptDrawnWhen, keptNested } from "./held-kept.js";
import { localCopy } from "./local-copy.js";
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

it.effect(
  "a nested read leaves an answer past the room it names unkept, letting go of the one kept under its key before, and the others under its entry standing",
  () =>
    Effect.gen(function* () {
      // Note that each answer's room counts its key with it: `"b1":"Approve",` comes to 15 characters.
      const kept = keptNested(memoryKept(), {
        read: "buttons",
        version: 1,
        entries: 10,
        each: 3,
        characters: 20,
        outerOf: (key: ButtonKey) => key.agentId,
        innerOf: (key: ButtonKey) => key.buttonId,
        schema: Schema.String,
      });

      const one = { agentId: "agent-1", buttonId: "b1" };
      const two = { agentId: "agent-1", buttonId: "b2" };

      yield* kept.keep(one, "Approve");
      yield* kept.keep(two, "Reject");
      yield* kept.keep(two, "Reject, and say why at length");
      assert.equal(
        yield* kept.loaded(two),
        undefined,
        "the answer past its room, and the one before it",
      );
      assert.equal(yield* kept.loaded(one), "Approve", "another answer under the entry stands");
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

it.effect(
  "a nested read kept through the account's store, which draws nothing, keeps each answer beside the others",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const backing = memoryKept();
        // A store as a browser tab's is while Instant surfaces is off: nothing is drawn, everything is written.
        const tab = { ...heldKeptDrawnWhen(backing, () => false), stored: backing.loaded };

        const local = yield* localCopy({
          open: () =>
            Effect.succeed({
              rows: { answered: () => Effect.void, loaded: () => Effect.undefined },
              queues: undefined,
              held: tab,
              collections: Effect.undefined,
            }),
          forget: () => Effect.void,
          keepsCollections: false,
        });

        yield* local.open("account-1", {
          kept: () => [],
          moves: Stream.empty,
          restored: () => Effect.void,
        });

        const kept = keptNested(local.held, {
          read: "buttons",
          version: 1,
          entries: 10,
          each: 5,
          outerOf: (key: ButtonKey) => key.agentId,
          innerOf: (key: ButtonKey) => key.buttonId,
          schema: Schema.String,
        });

        yield* kept.keep({ agentId: "agent-1", buttonId: "b1" }, "Approve");
        yield* kept.keep({ agentId: "agent-1", buttonId: "b2" }, "Reject");

        const entry = yield* backing.loaded({ read: "buttons", version: 1, key: "agent-1" });
        assert.deepEqual(JSON.parse(entry ?? "{}"), { b1: "Approve", b2: "Reject" });
      }),
    ),
);
