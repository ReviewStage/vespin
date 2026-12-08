import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type CollectionsStore, entityPool, rowOf } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { MESSAGE_ROLE } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect, Exit, Scope } from "effect";
import { SWITCHED_STORED } from "./sync-switches.js";
import { type PooledTurn, TURN, type TurnsKey, turnsPool } from "./turns-pool.js";

const OWN: TurnsKey = { agentId: "agent-a", callId: undefined };

const folder = Effect.provide(temporaryDirectoryScoped("turns-pool-"), NodeFileSystem.layer);

function turn(seq: number, agentId = OWN.agentId): AgentTranscriptMessage {
  return { id: `${agentId}-${seq}`, seq, role: MESSAGE_ROLE.ASSISTANT, parts: [] };
}

function turns(from: number, to: number, agentId?: string): readonly AgentTranscriptMessage[] {
  return Array.from({ length: to - from + 1 }, (_, at) => turn(to - at, agentId));
}

function opened(file: string) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file);
    const scope = yield* Scope.make();
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );
    const collections: CollectionsStore = { keep: database.keep, scope, heldRows: undefined };

    const pool = yield* Scope.provide(scope)(
      entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
        store: { collections: () => collections },
      }),
    );

    const kept = yield* Scope.provide(scope)(turnsPool(pool));

    const held = Effect.gen(function* () {
      const collection = yield* pool.collection(TURN);

      const query = createLiveQueryCollection({
        query: (q) => q.from({ turn: collection }),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => query.preload());
      const rows = query.toArray.map((row) => rowOf<PooledTurn, object>(row));
      yield* Effect.promise(() => query.cleanup());

      return rows.map(({ id }) => id).toSorted();
    });

    return { pool, turns: kept, held, close: Scope.close(scope, Exit.void) };
  });
}

function ids(messages: readonly AgentTranscriptMessage[]): readonly string[] {
  return messages.map(({ id }) => id).toSorted();
}

it.effect("a transcript's turns are kept on the device for its next open", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const first = yield* opened(file);
    yield* first.turns.landed(OWN, turns(1, 3));
    yield* first.close;

    const again = yield* opened(file);
    assert.deepEqual(yield* again.held, ids(turns(1, 3)));
    yield* again.close;
  }),
);

it.effect(
  "a full window that does not reach the kept turns replaces them, and one that reaches them keeps the older turns",
  () =>
    Effect.gen(function* () {
      const kept = yield* opened(join(yield* folder, "pool.sqlite"));
      yield* kept.turns.landed(OWN, turns(1, 10));
      yield* kept.turns.landed(OWN, turns(201, 300));
      assert.deepEqual(yield* kept.held, ids(turns(201, 300)));

      yield* kept.turns.landed(OWN, turns(251, 350));
      assert.deepEqual(yield* kept.held, ids(turns(201, 350)));
      yield* kept.close;
    }),
);

it.effect("a transcript keeps its newest 200 turns, and the device the 40 opened last", () =>
  Effect.gen(function* () {
    const kept = yield* opened(join(yield* folder, "pool.sqlite"));
    yield* kept.turns.landed(OWN, turns(1, 100));
    yield* kept.turns.landed(OWN, turns(51, 150));
    yield* kept.turns.landed(OWN, turns(101, 200));
    yield* kept.turns.landed(OWN, turns(151, 250));
    assert.deepEqual(yield* kept.held, ids(turns(51, 250)));

    for (const at of Array.from({ length: 40 }, (_, each) => each)) {
      yield* kept.turns.landed({ agentId: `other-${at}`, callId: undefined }, [
        turn(1, `other-${at}`),
      ]);
    }

    const others = Array.from({ length: 40 }, (_, at) => `other-${at}-1`).toSorted();
    assert.deepEqual(yield* kept.held, others);
    yield* kept.close;
  }),
);

it.effect("an agent the reader can no longer open has its kept turns forgotten", () =>
  Effect.gen(function* () {
    const kept = yield* opened(join(yield* folder, "pool.sqlite"));
    yield* kept.turns.landed(OWN, turns(1, 3));
    yield* kept.turns.landed({ agentId: "agent-a", callId: "call-1" }, [turn(9, "worker")]);
    yield* kept.turns.refused(OWN);
    assert.deepEqual(yield* kept.held, ["worker-9"]);
    yield* kept.close;
  }),
);

it.effect(
  "turns kept beside an unreadable list of opened transcripts are forgotten, so none outlives the caps",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const first = yield* opened(file);

      const stray = yield* first.pool.stand(TURN, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: { name: "turns", kind: SWITCHED_STORED.TURN.name },
        owns: true,
      });

      yield* stray.answer([{ ...turn(1, "stray"), seq: 1, agentId: "stray", call: "own" }], {
        cursor: "unreadable",
      });
      yield* first.close;

      const again = yield* opened(file);
      yield* again.turns.landed(OWN, [turn(1)]);
      assert.deepEqual(yield* again.held, ["agent-a-1"]);
      yield* again.close;
    }),
);
