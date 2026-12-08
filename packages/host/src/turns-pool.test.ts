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
import { Effect, Exit, Queue, Scope } from "effect";
import { POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { heldPoolRows } from "./pool-rows-read.js";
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

function whole(messages: readonly AgentTranscriptMessage[]) {
  return { messages, answered: messages.length };
}

function ids(messages: readonly AgentTranscriptMessage[]): readonly string[] {
  return messages.map(({ id }) => id).toSorted();
}

it.effect("a transcript's turns are kept on the device for its next open", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const first = yield* opened(file);
    yield* first.turns.landed(OWN, whole(turns(1, 3)));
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
      yield* kept.turns.landed(OWN, whole(turns(1, 10)));
      yield* kept.turns.landed(OWN, whole(turns(201, 300)));
      assert.deepEqual(yield* kept.held, ids(turns(201, 300)));

      yield* kept.turns.landed(OWN, whole(turns(251, 350)));
      assert.deepEqual(yield* kept.held, ids(turns(201, 350)));
      yield* kept.close;
    }),
);

it.effect("a transcript keeps its newest 200 turns, and the device the 40 opened last", () =>
  Effect.gen(function* () {
    const kept = yield* opened(join(yield* folder, "pool.sqlite"));
    yield* kept.turns.landed(OWN, whole(turns(1, 100)));
    yield* kept.turns.landed(OWN, whole(turns(51, 150)));
    yield* kept.turns.landed(OWN, whole(turns(101, 200)));
    yield* kept.turns.landed(OWN, whole(turns(151, 250)));
    assert.deepEqual(yield* kept.held, ids(turns(51, 250)));

    for (const at of Array.from({ length: 40 }, (_, each) => each)) {
      yield* kept.turns.landed(
        { agentId: `other-${at}`, callId: undefined },
        whole([turn(1, `other-${at}`)]),
      );
    }

    const others = Array.from({ length: 40 }, (_, at) => `other-${at}-1`).toSorted();
    assert.deepEqual(yield* kept.held, others);
    yield* kept.close;
  }),
);

it.effect("an agent forgotten on the device takes its workers' turns with it", () =>
  Effect.gen(function* () {
    const kept = yield* opened(join(yield* folder, "pool.sqlite"));
    yield* kept.turns.landed(OWN, whole(turns(1, 3)));
    yield* kept.turns.landed({ agentId: "agent-a", callId: "call-1" }, whole([turn(9, "worker")]));
    yield* kept.turns.landed(
      { agentId: "agent-b", callId: undefined },
      whole([turn(1, "agent-b")]),
    );
    yield* kept.turns.forgetAgent(OWN.agentId);
    assert.deepEqual(yield* kept.held, ["agent-b-1"]);
    yield* kept.close;
  }),
);

it.effect("a window the device could not draw whole leaves the kept turns as they stand", () =>
  Effect.gen(function* () {
    const kept = yield* opened(join(yield* folder, "pool.sqlite"));
    yield* kept.turns.landed(OWN, whole(turns(1, 150).slice(0, 100)));
    yield* kept.turns.landed(OWN, { messages: turns(1, 150).slice(0, 99), answered: 100 });
    assert.deepEqual(yield* kept.held, ids(turns(51, 150)));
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
      yield* again.turns.landed(OWN, whole([turn(1)]));
      assert.deepEqual(yield* again.held, ["agent-a-1"]);
      yield* again.close;
    }),
);

it.effect(
  "an agent's transcript draws its newest turns from the device, a screenful first and then the kept run, without its workers'",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const seeded = yield* opened(file);
      yield* seeded.turns.landed(OWN, whole(turns(1, 3)));
      yield* seeded.turns.landed(
        { agentId: OWN.agentId, callId: "call-1" },
        whole([turn(9, "worker")]),
      );
      yield* seeded.close;

      const reopened = yield* opened(file);
      const told = yield* Queue.unbounded<readonly string[]>();

      const reads = yield* heldPoolRows({
        accountId: () => undefined,
        pool: reopened.pool,
        turns: reopened.turns,
        gate: () => true,
        tell: (held) => {
          // SAFETY: what a turn index draws is that kind's rows.
          const rows = held[POOL_KIND.TURN]?.[POOL_INDEX.AGENT]?.[OWN.agentId]?.rows as
            | readonly PooledTurn[]
            | undefined;

          if (rows !== undefined && rows.length > 0) {
            Queue.offerUnsafe(
              told,
              rows.map(({ id }) => id),
            );
          }
        },
      });

      const holding = yield* Scope.make();
      yield* Scope.provide(holding)(
        reads.hold({ kind: POOL_KIND.TURN, index: POOL_INDEX.AGENT, value: OWN.agentId, shows: 2 }),
      );
      yield* reads.open;

      assert.deepEqual(yield* Queue.take(told), ["agent-a-3", "agent-a-2"]);
      assert.deepEqual(yield* Queue.take(told), ["agent-a-3", "agent-a-2", "agent-a-1"]);
      yield* Scope.close(holding, Exit.void);
      yield* reopened.close;
    }),
);
