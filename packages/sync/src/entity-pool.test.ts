import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { createLiveQueryCollection } from "@tanstack/db";
import { Deferred, Duration, Effect, Exit, Fiber, Schema, Scope } from "effect";
import { TestClock } from "effect/testing";
import {
  anyBeside,
  type EntityPool,
  entityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  type KeptAnswer,
  type KeptLoad,
  type KeptRead,
  type PoolRead,
  type RowKind,
  type WriteDeclaration,
} from "./entity-pool.js";
import type { InvalidationEvent } from "./invalidation-bus.js";
import { ephemeral, NOT_KEPT } from "./read-keeping.js";
import { SyncTelemetry } from "./telemetry.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";

const rowSchema = Schema.Struct({ id: Schema.String, name: Schema.String, runs: Schema.Number });

type Row = typeof rowSchema.Type;

const ROW = fieldKind((row: Row) => row.id);

const settled = Effect.repeat(Effect.yieldNow, { times: 20 });

function standing(pool: EntityPool, adopts = false) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const drawn = { times: 0 };

    const rows: HeldRows<Row> = yield* Scope.provide(scope)(
      pool.stand(ROW, {
        redraw: () =>
          Effect.sync(() => {
            drawn.times += 1;
          }),
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.HOLDER),
        ...(adopts ? { adopts: () => true } : undefined),
      }),
    );

    return { rows, drawn, letGo: Scope.close(scope, Exit.void) };
  });
}

const MAKES: WriteDeclaration<Row, FieldChange<Row>, Row, void> = {
  kind: ROW,
  keys: (row) => [row.id],
  change: (row) => ({ made: row }),
  send: () => Effect.never,
};

function shownOver(pool: EntityPool, row: Row) {
  return Effect.gen(function* () {
    const probe = yield* standing(pool, true);
    const write = yield* Effect.forkChild(pool.write(MAKES, row));
    yield* settled;
    const shown = probe.rows.rows();
    yield* Fiber.interrupt(write);
    yield* probe.letGo;

    return shown;
  });
}

it.effect(
  "an answer of only what moved keeps every row the read held, takes up its own, and lets go those it names gone, but one another read holds",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const feed = yield* standing(pool);
      const inbox = yield* standing(pool);
      const triage = { id: "1", name: "Triage", runs: 0 };
      const billing = { id: "2", name: "Billing", runs: 0 };
      const invites = { id: "3", name: "Invites", runs: 0 };
      const exports = { id: "4", name: "Exports", runs: 0 };
      yield* feed.rows.answer([triage, billing, exports]);
      yield* inbox.rows.answer([billing]);

      const moved = yield* feed.rows.answer([invites], { gone: ["1", "2"] });

      assert.deepEqual(moved.toSorted(), ["1", "2", "3"]);
      assert.deepEqual(feed.rows.rows(), [exports, invites]);
      assert.deepEqual(inbox.rows.rows(), [billing], "a row another read holds stays");

      const made = { id: "1", name: "Made", runs: 0 };
      assert.deepEqual(yield* shownOver(pool, made), [made], "nothing of the row let go is left");
    }).pipe(Effect.scoped),
);

it.effect(
  "an answer lands while a write stands, and the write is drawn over the newer row it brings",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const list = yield* standing(pool);
      yield* list.rows.answer([
        { id: "1", name: "Triage", runs: 0 },
        { id: "2", name: "Deploy", runs: 0 },
      ]);
      const answered = yield* Deferred.make<void>();

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: () => Effect.as(Deferred.await(answered), { answer: "renamed", txid: undefined }),
      };

      const write = yield* Effect.forkChild(pool.write(rename, "Triage issues"));
      yield* settled;
      assert.deepEqual(list.rows.rows()[0], { id: "1", name: "Triage issues", runs: 0 });

      yield* list.rows.answer([
        { id: "1", name: "Triage", runs: 3 },
        { id: "2", name: "Deploy to production", runs: 0 },
      ]);

      assert.deepEqual(list.rows.rows(), [
        { id: "1", name: "Triage issues", runs: 3 },
        { id: "2", name: "Deploy to production", runs: 0 },
      ]);
      yield* Deferred.succeed(answered, undefined);
      assert.equal(yield* Fiber.join(write), "renamed");
    }).pipe(Effect.scoped),
);

function waitingForever(pool: EntityPool, adopts = false) {
  return pool.stand(ROW, {
    redraw: () => Effect.void,
    confirmation: () => () => Effect.never,
    kept: ephemeral(NOT_KEPT.HOLDER),
    ...(adopts ? { adopts: () => true } : undefined),
  });
}

const RENAMES: WriteDeclaration<Row, FieldChange<Row>, Row, string> = {
  kind: ROW,
  keys: (row) => [row.id],
  change: (row) => () => ({ name: row.name }),
  send: () => Effect.succeed({ answer: "renamed", txid: "7" }),
};

it.effect(
  "a write that leaves the row as the read holding it shows it stands down at once, since that read could never show it",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const list = yield* waitingForever(pool);
      const triage = { id: "1", name: "Triage", runs: 0 };
      yield* list.answer([triage]);

      yield* pool.write(RENAMES, triage);
      yield* settled;

      assert.equal(pool.standing(ROW)?.pending.has("1"), false);
    }).pipe(Effect.scoped),
);

it.effect(
  "a read that shows every row a write makes waits on no write to a row another read holds",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const elsewhere = yield* standing(pool);
      yield* waitingForever(pool, true);
      yield* elsewhere.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);

      yield* pool.write(RENAMES, { id: "1", name: "Triage issues", runs: 0 });
      yield* settled;

      assert.equal(pool.standing(ROW)?.pending.has("1"), false);
    }).pipe(Effect.scoped),
);

it.effect("an answer read at an older sync id never replaces a row taken at a newer one", () =>
  Effect.gen(function* () {
    const pool = yield* entityPool();
    const feed = yield* standing(pool);
    const inbox = yield* standing(pool);

    yield* feed.rows.answer([{ id: "1", name: "Triage issues", runs: 2 }], { at: 20n });
    yield* inbox.rows.answer([{ id: "1", name: "Triage", runs: 1 }], { at: 10n });

    assert.deepEqual(inbox.rows.rows(), [{ id: "1", name: "Triage issues", runs: 2 }]);
  }).pipe(Effect.scoped),
);

it.effect(
  "a write the service does not answer fails at once and is undrawn, and one behind it is sent once it has failed",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const list = yield* standing(pool);
      const triage = { id: "1", name: "Triage", runs: 0 };
      yield* list.rows.answer([triage]);
      const unanswered = yield* Deferred.make<void>();
      const sent: string[] = [];

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (name) => {
          sent.push(name);

          return Effect.as(Deferred.await(unanswered), { refused: `no answer for ${name}` });
        },
      };

      const first = yield* Effect.forkChild(pool.write(rename, "first"));
      yield* settled;
      const second = yield* Effect.forkChild(pool.write(rename, "second"));
      yield* settled;
      assert.equal(list.rows.row("1")?.name, "second");
      assert.deepEqual(sent, ["first"]);

      yield* Deferred.succeed(unanswered, undefined);

      assert.deepEqual(
        [yield* Fiber.join(first), yield* Fiber.join(second)],
        ["no answer for first", "no answer for second"],
      );
      assert.deepEqual(sent, ["first", "second"]);
      assert.deepEqual(list.rows.rows(), [triage]);
    }).pipe(Effect.scoped),
);

function keptStanding(
  kept: KeptRead<Row>,
  load?: KeptLoad,
  before: (pool: EntityPool) => Effect.Effect<unknown> = () => Effect.void,
  read: Partial<PoolRead<Row>> = {},
) {
  return Effect.gen(function* () {
    const told: KeptAnswer[] = [];

    const pool = yield* entityPool({
      mintKey: () => "key",
      store: {
        rows: {
          answered: (answer) => Effect.sync(() => void told.push(answer)),
          loaded: () => Effect.succeed(load),
        },
      },
    });

    yield* before(pool);
    const scope = yield* Scope.make();

    const rows = yield* Scope.provide(scope)(
      pool.stand(ROW, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept,
        ...read,
      }),
    );

    return { pool, rows, told, letGo: Scope.close(scope, Exit.void) };
  });
}

it.effect(
  "a kept read hands the store the synced rows that moved and the keys it holds, past a whole answer only the keys that moved since, another read's among them, and nothing as it closes",
  () =>
    Effect.gen(function* () {
      const { pool, rows, told, letGo } = yield* keptStanding({
        name: "feed",
        kind: "row",
        workspace: "w",
        row: rowSchema,
      });

      const triage = { id: "1", name: "Triage", runs: 0 };
      const deploy = { id: "2", name: "Deploy", runs: 0 };
      yield* rows.answer([triage, deploy], { cursor: { syncId: 1 } });

      const rename = yield* Effect.forkChild(
        pool.write({ ...MAKES, change: () => () => ({ name: "Renamed" }) }, deploy),
      );

      yield* settled;
      const ship = { id: "3", name: "Ship", runs: 0 };
      yield* rows.answer([{ ...deploy, runs: 1 }, ship], { cursor: { syncId: 2 } });
      yield* Fiber.interrupt(rename);

      const launch = { id: "4", name: "Launch", runs: 0 };

      yield* rows.answer([{ ...ship, runs: 1 }, launch], {
        gone: ["2"],
        cursor: { syncId: 3 },
      });

      const other = yield* pool.stand(ROW, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.HOLDER),
      });

      yield* other.answer([{ ...ship, runs: 2 }]);
      yield* rows.answer([], { gone: [], cursor: { syncId: 4 } });
      yield* letGo;

      assert.deepEqual(told, [
        {
          read: "feed",
          kind: "row",
          workspace: "w",
          upserted: [
            { key: "1", row: triage },
            { key: "2", row: deploy },
          ],
          deleted: [],
          held: { every: ["1", "2"] },
          cursor: { syncId: 1 },
        },
        {
          read: "feed",
          kind: "row",
          workspace: "w",
          upserted: [
            { key: "2", row: { ...deploy, runs: 1 } },
            { key: "3", row: ship },
          ],
          deleted: ["1"],
          held: { every: ["2", "3"] },
          cursor: { syncId: 2 },
        },
        {
          read: "feed",
          kind: "row",
          workspace: "w",
          upserted: [
            { key: "3", row: { ...ship, runs: 1 } },
            { key: "4", row: launch },
          ],
          deleted: ["2"],
          held: { appended: ["4"] },
          cursor: { syncId: 3 },
        },
        {
          read: "feed",
          kind: "row",
          workspace: "w",
          upserted: [{ key: "3", row: { ...ship, runs: 2 } }],
          deleted: [],
          held: { appended: [] },
          cursor: { syncId: 4 },
        },
      ]);
    }),
);

it.effect(
  "a kept read draws the rows the store kept, and starts unread where one of them is not its kind's row",
  () =>
    Effect.gen(function* () {
      const kept = { name: "feed", kind: "row", row: rowSchema };
      const triage = { id: "1", name: "Triage", runs: 0 };

      const whole = yield* keptStanding(kept, { rows: [triage], cursor: "c1" });

      const broken = yield* keptStanding(kept, {
        rows: [triage, { id: "2", name: "Deploy" }],
        cursor: "c1",
      });

      expect(
        [whole, broken].map(({ rows }) => ({ drawn: rows.rows(), stored: rows.stored })),
      ).toEqual([
        { drawn: [triage], stored: "c1" },
        { drawn: [], stored: undefined },
      ]);
    }),
);

it.effect(
  "a ranked kept read holds its leading rows before those it holds apart, each by rank, pinned first and ties in the order they were answered",
  () =>
    Effect.gen(function* () {
      const { rows, told, letGo } = yield* keptStanding(
        { name: "feed", kind: "row", row: rowSchema },
        undefined,
        undefined,
        {
          ranks: (row) => (row.runs < 0 ? Number.NEGATIVE_INFINITY : row.runs),
          restores: { leads: (row) => !row.name.startsWith("Apart") },
        },
      );

      yield* rows.answer(
        [
          { id: "1", name: "Older", runs: 2 },
          { id: "2", name: "Apart", runs: 0 },
          { id: "3", name: "Pinned", runs: -1 },
          { id: "4", name: "Tied", runs: 1 },
          { id: "5", name: "Tied too", runs: 1 },
          { id: "6", name: "Pinned too", runs: -1 },
          { id: "7", name: "Apart pinned", runs: -1 },
        ],
        { cursor: { syncId: 1 } },
      );

      yield* letGo;

      assert.deepEqual(told[0]?.held, { every: ["3", "6", "4", "5", "1", "7", "2"] });
    }),
);

it.effect(
  "a first whole answer too big for one tick still draws, holds, and keeps every row, and the next whole answer lets go of the one it leaves out",
  () =>
    Effect.gen(function* () {
      const { rows, told, letGo } = yield* keptStanding({
        name: "feed",
        kind: "row",
        row: rowSchema,
      });

      const many = Array.from({ length: 1_201 }, (_, at) => ({
        id: `${at}`,
        name: `Task ${at}`,
        runs: 0,
      }));

      const moved = yield* rows.answer(many, { cursor: { syncId: 1 } });
      const left = yield* rows.answer(many.slice(1), { cursor: { syncId: 2 } });
      const shown = rows.rows();
      yield* letGo;

      assert.equal(new Set(moved).size, 1_201);
      assert.deepEqual(left, ["0"]);
      assert.deepEqual(shown, many.slice(1));
      assert.equal(told[0]?.upserted.length, 1_201);
      assert.deepEqual(told[1]?.deleted, ["0"]);
    }),
);

it.effect("a newer answer that lands while a first one is still being laid keeps its row", () =>
  Effect.gen(function* () {
    const pool = yield* entityPool({
      mintKey: () => "key",
    });

    const first = yield* standing(pool);
    const other = yield* standing(pool);

    const many = Array.from({ length: 1_201 }, (_, at) => ({
      id: `${at}`,
      name: `Task ${at}`,
      runs: 0,
    }));

    const laying = yield* Effect.forkChild(first.rows.answer(many, { at: 1n }));
    yield* Effect.yieldNow;
    const renamed = { id: "1100", name: "Renamed", runs: 1 };
    yield* other.rows.answer([renamed], { at: 2n });
    yield* Fiber.join(laying);

    assert.deepEqual(first.rows.row("1100"), renamed);
  }).pipe(Effect.scoped),
);

it.effect(
  "a bounded kept read hands the store only its first rows that fit, and its cursor whole once it leaves one out",
  () =>
    Effect.gen(function* () {
      const { rows, told } = yield* keptStanding({
        name: "inbox",
        kind: "row",
        row: rowSchema,
        bound: { size: (row) => row.name.length, within: 10 },
      });

      const triage = { id: "1", name: "Triage", runs: 0 };
      const ship = { id: "2", name: "Ship", runs: 0 };
      yield* rows.answer([triage, ship], { cursor: "c1" });
      yield* rows.answer([triage, ship, { id: "3", name: "Deploy", runs: 0 }], { cursor: "c2" });

      assert.deepEqual(
        told.map(({ upserted, held, cursor }) => ({ upserted, held, cursor })),
        [
          {
            upserted: [
              { key: "1", row: triage },
              { key: "2", row: ship },
            ],
            held: { every: ["1", "2"] },
            cursor: "c1",
          },
          { upserted: [], held: { every: ["1", "2"] }, cursor: "c2" },
        ],
      );
    }),
);

const TAG = fieldKind((row: Row) => row.id);

it.effect(
  "a write's change beside it draws over its other kind on its turn there, stays until that kind confirms the answer even when the write settles at once, and goes when the write is refused",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const list = yield* standing(pool);
      const confirmed = yield* Deferred.make<void>();

      const tags: HeldRows<Row> = yield* pool.stand(TAG, {
        redraw: () => Effect.void,
        confirmation: () => () => Effect.as(Deferred.await(confirmed), true),
        kept: ephemeral(NOT_KEPT.HOLDER),
      });

      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* tags.answer([{ id: "t", name: "open", runs: 0 }]);
      const answered = yield* Deferred.make<boolean>();

      const laterSent: string[] = [];

      const answers: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: () =>
          Effect.map(Deferred.await(answered), (kept) =>
            kept ? { answer: "kept", txid: undefined } : { refused: "refused" },
          ),
        beside: () => [
          anyBeside({
            kind: TAG,
            keys: () => ["t"],
            change: () => () => ({ name: "answered" }),
            confirmedBy: () => "9",
          }),
        ],
      };

      const later: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: TAG,
        keys: () => ["t"],
        change: () => () => ({ runs: 1 }),
        send: () =>
          Effect.sync(() => {
            laterSent.push("later");

            return { answer: "later", txid: undefined };
          }),
      };

      const refusedWrite = yield* Effect.forkChild(pool.write(answers, "Refused"));
      yield* settled;
      assert.equal(tags.rows()[0]?.name, "answered");
      const laterWrite = yield* Effect.forkChild(pool.write(later, ""));
      yield* settled;
      assert.deepEqual(laterSent, [], "a later write there waits its turn");

      yield* Deferred.succeed(answered, false);
      assert.equal(yield* Fiber.join(refusedWrite), "refused");
      assert.equal(yield* Fiber.join(laterWrite), "later");
      assert.deepEqual(tags.rows(), [{ id: "t", name: "open", runs: 1 }]);

      const again = yield* Deferred.make<boolean>();

      const keptWrite = yield* Effect.forkChild(
        pool.write(
          {
            ...answers,
            send: () =>
              Effect.as(Deferred.await(again), {
                answer: "kept",
                txid: undefined,
                settled: true as const,
              }),
          },
          "Kept",
        ),
      );

      yield* settled;
      yield* Deferred.succeed(again, true);
      assert.equal(yield* Fiber.join(keptWrite), "kept");
      yield* settled;
      assert.equal(tags.rows()[0]?.name, "answered", "held until its kind confirms the answer");

      yield* tags.answer([{ id: "t", name: "answered", runs: 1 }]);
      yield* Deferred.succeed(confirmed, undefined);
      yield* settled;
      assert.deepEqual(tags.rows(), [{ id: "t", name: "answered", runs: 1 }]);
    }).pipe(Effect.scoped),
);

it.effect(
  "an index a kind builds later waits for the first draw, then builds once the delay after it runs",
  () =>
    Effect.gen(function* () {
      const drawn = yield* Deferred.make<void>();

      const pool = yield* entityPool({
        mintKey: () => "key",
        drawn: Deferred.await(drawn),
      });

      const NAMED: RowKind<Row, FieldChange<Row>> = {
        ...ROW,
        indexed: [{ field: (row) => row.name, later: true }],
      };

      const collection = yield* pool.collection(NAMED);

      yield* TestClock.adjust(Duration.seconds(30));
      assert.equal(collection.indexes.size, 0, "nothing is built before the first draw");

      yield* Deferred.succeed(drawn, undefined);
      yield* TestClock.adjust(Duration.seconds(4));
      assert.equal(collection.indexes.size, 0, "nothing is built before the delay runs");

      yield* TestClock.adjust(Duration.seconds(1));
      yield* settled;
      assert.equal(collection.indexes.size, 1);
    }).pipe(Effect.scoped),
);

it.effect("an index a kind builds later still builds when the first draw dies", () =>
  Effect.gen(function* () {
    const pool = yield* entityPool({
      mintKey: () => "key",
      drawn: Effect.die("the window went away"),
    });

    const NAMED: RowKind<Row, FieldChange<Row>> = {
      ...ROW,
      indexed: [{ field: (row) => row.name, later: true }],
    };

    const collection = yield* pool.collection(NAMED);

    yield* TestClock.adjust(Duration.seconds(5));
    yield* settled;
    assert.equal(collection.indexes.size, 1);
  }).pipe(Effect.scoped),
);

const renameOver = (
  send: WriteDeclaration<Row, FieldChange<Row>, string, string>["send"],
): WriteDeclaration<Row, FieldChange<Row>, string, string> => ({
  kind: ROW,
  keys: () => ["1"],
  change: (name) => () => ({ name }),
  send,
});

const TRIAGE: Row = { id: "1", name: "Triage", runs: 0 };

function resettable(forget: Effect.Effect<void> = Effect.void) {
  return entityPool({ store: { forget } });
}

it.effect(
  "a reset leaves no row in any collection and no subscription open, and a read still standing takes the next account's rows",
  () =>
    Effect.gen(function* () {
      const forgotten = { times: 0 };

      const pool = yield* resettable(
        Effect.sync(() => {
          forgotten.times += 1;
        }),
      );

      const OTHER = fieldKind((row: Row) => row.id);
      const list = yield* standing(pool);
      yield* list.rows.answer([TRIAGE]);
      const before = [yield* pool.collection(ROW), yield* pool.collection(OTHER)];

      const queries = before.map((collection) =>
        createLiveQueryCollection({
          query: (q) => q.from({ row: collection }),
          startSync: true,
          gcTime: 0,
        }),
      );

      for (const query of queries)
        query.subscribeChanges(() => undefined, { includeInitialState: false });

      assert.deepEqual(
        before.map((collection) => collection.subscriberCount),
        [1, 1],
      );

      yield* pool.resetReplica;
      const after = [yield* pool.collection(ROW), yield* pool.collection(OTHER)];

      assert.deepEqual(
        [...before, ...after].map(({ size, subscriberCount }) => ({ size, subscriberCount })),
        Array.from({ length: 4 }, () => ({ size: 0, subscriberCount: 0 })),
      );
      assert.deepEqual(list.rows.rows(), []);
      assert.equal(pool.row(ROW, "1"), undefined);
      assert.equal(forgotten.times, 1);

      const next = { id: "2", name: "Billing", runs: 0 };
      yield* list.rows.answer([next]);
      assert.deepEqual(list.rows.rows(), [next]);
      assert.equal(after[0]?.size, 1);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write answered after a reset leaves the next account's row alone, and one behind it is never sent",
  () =>
    Effect.gen(function* () {
      const pool = yield* resettable();
      const leaving = yield* Deferred.make<void>();
      const sent: string[] = [];

      const rename = (name: string) =>
        pool.write(
          renameOver(() =>
            Effect.gen(function* () {
              sent.push(name);
              yield* Deferred.await(leaving);

              return { answer: "renamed", txid: undefined };
            }),
          ),
          name,
        );

      const list = yield* standing(pool);
      yield* list.rows.answer([TRIAGE]);
      const first = yield* Effect.forkChild(rename("first"));
      yield* settled;
      const second = yield* Effect.forkChild(rename("second"));
      yield* settled;

      yield* pool.resetReplica;
      yield* list.rows.answer([TRIAGE]);
      yield* Deferred.succeed(leaving, undefined);
      yield* Fiber.await(first);
      yield* Fiber.await(second);
      yield* settled;

      assert.deepEqual(sent, ["first"]);
      assert.deepEqual(list.rows.rows(), [TRIAGE]);
    }).pipe(Effect.scoped),
);

const SCOPED: RowKind<Row, FieldChange<Row>> = {
  ...fieldKind((row: Row) => row.id),
  scopesOf: (row) => [row.name],
};

function hearing(
  pool: EntityPool,
  kind: InvalidationEvent["kind"],
  ...scopeIds: readonly string[]
) {
  const heard: InvalidationEvent[] = [];

  const stop = pool.invalidations.subscribe(
    scopeIds.map((scopeId) => ({ kind, scopeId })),
    (event) => heard.push(event),
  );

  return { taken: () => heard.splice(0), stop };
}

const HOLDS: PoolRead<Row, FieldChange<Row>> = {
  redraw: () => Effect.void,
  confirmation: () => undefined,
  kept: ephemeral(NOT_KEPT.HOLDER),
};

it.effect(
  "a kind that names its rows' scopes wakes only the scopes a row leaves and enters, told apart by an answer and a standing write",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const list = yield* pool.stand(SCOPED, HOLDS);
      const triage = hearing(pool, SCOPED, "Triage");
      const deploy = hearing(pool, SCOPED, "Deploy", "Shipped");

      const event = (scopes: readonly string[], keys: readonly string[], source: string) => ({
        kind: SCOPED,
        scopes: new Set(scopes),
        keys,
        source,
      });

      yield* list.answer([{ id: "1", name: "Triage", runs: 0 }]);
      assert.deepEqual(triage.taken(), [event(["Triage"], ["1"], "sync")]);
      assert.deepEqual(deploy.taken(), []);

      yield* list.answer([{ id: "2", name: "Deploy", runs: 0 }], { gone: [] });
      assert.deepEqual(triage.taken(), []);
      assert.deepEqual(deploy.taken(), [event(["Deploy"], ["2"], "sync")]);

      const gate = yield* Deferred.make<void>();

      const moves: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: SCOPED,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: () => Effect.as(Deferred.await(gate), { refused: "refused" }),
      };

      const write = yield* Effect.forkChild(pool.write(moves, "Shipped"));
      yield* settled;
      const laid = event(["Triage", "Shipped"], ["1"], "optimistic");
      assert.deepEqual(triage.taken(), [laid], "the scope the row leaves hears it");
      assert.deepEqual(deploy.taken(), [laid], "one event reaches a listener of two scopes once");

      yield* Deferred.succeed(gate, undefined);
      yield* Fiber.join(write);
      const undone = event(["Shipped", "Triage"], ["1"], "optimistic");
      assert.deepEqual(triage.taken(), [undone]);

      triage.stop();
      yield* list.answer([], { gone: ["1"] });
      assert.deepEqual(triage.taken(), [], "a listener let go hears nothing more");
    }).pipe(Effect.scoped),
);

it.effect(
  "an answer under a standing write wakes the scope the write shows its row in, which reads the row as drawn",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const list = yield* pool.stand(SCOPED, HOLDS);
      yield* list.answer([{ id: "1", name: "Triage", runs: 0 }]);

      yield* Effect.forkChild(
        pool.write(
          { ...RENAMES, kind: SCOPED, send: () => Effect.never },
          {
            id: "1",
            name: "Shipped",
            runs: 0,
          },
        ),
      );
      yield* settled;
      const read: unknown[] = [];

      pool.invalidations.subscribe([{ kind: SCOPED, scopeId: "Shipped" }], () => {
        read.push(pool.row(SCOPED, "1"), pool.standing(SCOPED)?.drawn.base.get("1"));
      });

      yield* list.answer([{ id: "1", name: "Triage", runs: 3 }]);

      const drawn = { id: "1", name: "Shipped", runs: 3 };
      assert.deepEqual(read, [drawn, drawn]);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write over a row no one has read, and a reset, wake every scope of their kind alone",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      yield* pool.stand(SCOPED, HOLDS);
      const scoped = hearing(pool, SCOPED, "Triage");
      const other = hearing(pool, ROW, "Triage");
      const seen = { times: 0 };

      pool.watch(() => {
        seen.times += 1;
      });

      const unread = { id: "9", name: "Triage", runs: 0 };

      const write = yield* Effect.forkChild(
        pool.write({ ...RENAMES, kind: SCOPED, send: () => Effect.never }, unread),
      );

      yield* settled;
      assert.deepEqual(scoped.taken(), [
        { kind: SCOPED, scopes: "all", keys: ["9"], source: "optimistic" },
      ]);
      yield* Fiber.interrupt(write);
      scoped.taken();

      yield* pool.resetReplica;
      assert.deepEqual(scoped.taken(), [{ kind: SCOPED, scopes: "all", keys: [], source: "sync" }]);

      const before = seen.times;
      const list = yield* standing(pool);
      yield* list.rows.answer([unread]);

      const renamed = yield* Effect.forkChild(
        pool.write({ ...RENAMES, send: () => Effect.never }, { ...unread, name: "Shipped" }),
      );

      yield* settled;
      yield* Fiber.interrupt(renamed);
      assert.ok(seen.times > before, "the broadcast still hears a kind that names no scopes");
      assert.deepEqual([...other.taken(), ...scoped.taken()], []);
    }).pipe(Effect.scoped),
);

it.effect("an answer that takes over 50ms to land is reported, and a quicker one is not", () =>
  Effect.gen(function* () {
    const telemetry = recordingTelemetry();
    const pool = yield* Effect.provideService(entityPool(), SyncTelemetry, telemetry.sink);
    const list = yield* standing(pool);
    let redrawMs = 0;

    const beside = yield* pool.stand(ROW, {
      redraw: () => Effect.sleep(redrawMs),
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.HOLDER),
    });

    const row = { id: "1", name: "a member's words", runs: 0 };
    yield* beside.answer([row]);

    const landedIn = (milliseconds: number, runs: number) =>
      Effect.gen(function* () {
        redrawMs = milliseconds;
        const landing = yield* Effect.forkChild(list.rows.answer([{ ...row, runs }]));
        yield* settled;
        yield* TestClock.adjust(milliseconds);
        yield* Fiber.join(landing);
      });

    yield* landedIn(50, 1);
    assert.deepEqual(telemetry.of("host.delivery.slow"), []);
    yield* landedIn(60, 2);
    assert.deepEqual(telemetry.of("host.delivery.slow"), [
      { name: "host.delivery.slow", value: 60, attributes: { phase: "pool_land" } },
    ]);
  }).pipe(Effect.scoped),
);
