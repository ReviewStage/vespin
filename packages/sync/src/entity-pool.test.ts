import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Deferred, Effect, Exit, Fiber, Schema, Scope } from "effect";
import {
  anyWrite,
  type EntityPool,
  entityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  type KeptAnswer,
  type KeptLoad,
  type KeptRead,
  type PoolStore,
  QUEUE_BOUND,
  type WriteDeclaration,
} from "./entity-pool.js";
import { ephemeral, NOT_KEPT } from "./read-keeping.js";

/**
 * The pool: a write stands over the rows without holding back what the reads
 * answer meanwhile, is kept until the service takes it, and lands once, in
 * order on its keys, as the account that asked it. Synthetic rows.
 */

interface Row {
  readonly id: string;
  readonly name: string;
  readonly runs: number;
}

const ROW = fieldKind((row: Row) => row.id);

const settled = Effect.repeat(Effect.yieldNow, { times: 20 });

/** A read stood on the pool in a scope of its own, which the test closes to let it go, counting how often the pool draws it again; one that `adopts` shows every row a write makes. */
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

/** A write that makes `row` and stands until the service answers, which it never does. */
const MAKES: WriteDeclaration<Row, FieldChange<Row>, Row, void> = {
  kind: ROW,
  keys: (row) => [row.id],
  change: (row) => ({ made: row }),
  send: () => Effect.never,
};

/** What a read that adopts shows of `row`'s key while a write making it stands: the pool's own row where it still holds one, else the one made. */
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

/** A read whose wait for a write's transaction never settles, as one whose follow can never show it. */
function waitingForever(pool: EntityPool, adopts = false) {
  return pool.stand(ROW, {
    redraw: () => Effect.void,
    confirmation: () => () => Effect.never,
    kept: ephemeral(NOT_KEPT.HOLDER),
    ...(adopts ? { adopts: () => true } : undefined),
  });
}

/** A rename the service takes at once, in transaction 7. */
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
  "a write that may wait stands while the service answers nothing, is kept, and lands once sent again under its key",
  () =>
    Effect.gen(function* () {
      const reachable = { now: false };
      const sentUnder: (string | undefined)[] = [];

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (_name, { key }) =>
          Effect.sync(() => {
            sentUnder.push(key);

            return reachable.now
              ? { answer: "renamed", txid: undefined }
              : { refused: "not renamed", unanswered: true as const };
          }),
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const options = { mintKey: () => "key-1", replayRefused: Effect.void };
      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(entityPool(options));
      const list = yield* Scope.provide(quit)(standing(before));
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);

      const answered = yield* before.write(rename, "Triage issues");
      const kept = before.queued();
      yield* Scope.close(quit, Exit.void);
      const after = yield* entityPool(options);
      const relaunched = yield* standing(after);
      yield* relaunched.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* after.requeue(kept, [anyWrite(rename)]);
      const drawn = relaunched.rows.rows();
      reachable.now = true;
      yield* after.resend;
      yield* settled;

      assert.equal(answered, "waits");
      assert.deepEqual(kept, [{ name: "rename", key: "key-1", input: "Triage issues" }]);
      assert.deepEqual(drawn, [{ id: "1", name: "Triage issues", runs: 0 }]);
      assert.deepEqual(
        sentUnder,
        ["key-1", "key-1"],
        "sent once more, under the key it was kept with",
      );
      assert.deepEqual(after.queued(), []);
    }).pipe(Effect.scoped),
);

it.effect(
  "writes laid back from the store wait to be sent again however many there are, so laying them back sends none, and a newer write on their row waits behind them",
  () =>
    Effect.gen(function* () {
      const sent: string[] = [];

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (name) =>
          Effect.sync(() => {
            sent.push(name);

            return { refused: "not renamed", unanswered: true as const };
          }),
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const pool = yield* entityPool({ mintKey: () => "key-new", replayRefused: Effect.void });

      // Note that a store may hold more than the bound, since a write is kept before it is first sent and a quit leaves one in flight kept.
      const kept = Array.from({ length: QUEUE_BOUND + 1 }, (_, at) => ({
        name: "rename",
        key: `key-${at}`,
        input: `Triage ${at}`,
      }));

      yield* pool.requeue(kept, [anyWrite(rename)]);
      const sentLayingBack = [...sent];
      // A newer rename of the same row, asked past the bound, waits behind them, so the oldest is sent again first rather than the newest ahead of it.
      const answered = yield* pool.write(rename, "Triage newest");
      yield* settled;

      assert.deepEqual(sentLayingBack, []);
      assert.equal(answered, "waits");
      assert.deepEqual(sent, ["Triage 0"]);
      assert.equal(pool.queued().length, QUEUE_BOUND + 2);
    }).pipe(Effect.scoped),
);

it.effect(
  "a waiting write is never sent as the account the session moved to while a resend round runs",
  () =>
    Effect.gen(function* () {
      const session = { holder: "account-a" };
      const reachable = { now: false };
      const gate = yield* Deferred.make<void>();
      const sentAs: string[] = [];
      const refusedCount = { now: 0 };

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: () => {
          const sent = Effect.sync(() => sentAs.push(session.holder));

          return reachable.now
            ? Effect.andThen(
                sent,
                Effect.as(Deferred.await(gate), { answer: "renamed", txid: undefined }),
              )
            : Effect.andThen(
                sent,
                Effect.succeed({ refused: "not renamed", unanswered: true as const }),
              );
        },
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayRefused: Effect.sync(() => {
          refusedCount.now += 1;
        }),
        holder: () => session.holder,
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* pool.write(rename, "Triage issues");
      yield* pool.write(rename, "Triage bugs");
      yield* settled;
      reachable.now = true;

      const round = yield* Effect.forkChild(pool.resend);
      yield* settled;
      session.holder = "account-b";
      yield* Deferred.succeed(gate, undefined);
      yield* Fiber.join(round);
      yield* settled;

      assert.ok(!sentAs.includes("account-b"), `sent as ${sentAs.join(", ")}`);
      assert.deepEqual(pool.queued(), []);
      assert.deepEqual(list.rows.rows(), [{ id: "1", name: "Triage issues", runs: 0 }]);
      assert.equal(refusedCount.now, 0, "a write let go is not told as one the service refused");
    }).pipe(Effect.scoped),
);

/**
 * A pool whose store holds `load` for every kept read and records each kept
 * answer, after `before` runs on it, and a kept read stood on it in a scope
 * the test closes.
 */
function keptStanding(
  kept: KeptRead<Row>,
  load?: KeptLoad,
  before: (pool: EntityPool) => Effect.Effect<unknown> = () => Effect.void,
) {
  return Effect.gen(function* () {
    const told: KeptAnswer[] = [];

    const pool = yield* entityPool({
      mintKey: () => "key",
      replayRefused: Effect.void,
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
      pool.stand(ROW, { redraw: () => Effect.void, confirmation: () => undefined, kept }),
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
      });

      const triage = { id: "1", name: "Triage", runs: 0 };
      const deploy = { id: "2", name: "Deploy", runs: 0 };
      yield* rows.answer([triage, deploy], { cursor: { syncId: 1 } });

      // Note that a write standing over a row never reaches the store; only the service's next answer does.
      const rename = yield* Effect.forkChild(
        pool.write({ ...MAKES, change: () => () => ({ name: "Renamed" }) }, deploy),
      );

      yield* settled;
      const ship = { id: "3", name: "Ship", runs: 0 };
      yield* rows.answer([{ ...deploy, runs: 1 }, ship], { cursor: { syncId: 2 } });
      yield* Fiber.interrupt(rename);

      // Past a sync id, Deploy goes and Launch comes; then another read answers Ship moved, which the kept read's next answer hands on though it names no row.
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
  "a bounded kept read hands the store only its first rows that fit, and its cursor whole once it leaves one out",
  () =>
    Effect.gen(function* () {
      const { rows, told } = yield* keptStanding({
        name: "inbox",
        kind: "row",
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

/** How the service answers each send in turn, and what the pool is asked after the first. */
const OUTBOX_CASES = [
  { stands: "settles as the service takes it at once", answers: ["took"], after: "nothing" },
  { stands: "settles once sent again", answers: ["silent", "took"], after: "resend" },
  { stands: "is refused once sent again", answers: ["silent", "refused"], after: "resend" },
  { stands: "is let go", answers: ["silent"], after: "letGoQueued" },
] as const;

it.effect.each(OUTBOX_CASES)(
  "a write that may wait reaches the store before it is sent, and leaves it as it $stands",
  ({ answers, after }) =>
    Effect.gen(function* () {
      const told: string[] = [];
      const left = [...answers];

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: () =>
          Effect.sync(() => {
            const answer = left.shift();

            told.push(`sent ${answer}`);

            if (answer === "took") return { answer: "renamed", txid: undefined };

            if (answer === "refused") return { refused: "not renamed" };

            return { refused: "not renamed", unanswered: true as const };
          }),
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const store: PoolStore = {
        outbox: {
          added: (entry) =>
            Effect.sync(() => told.push(`added ${entry.key} ${String(entry.input)}`)),
          removed: (entry) => Effect.sync(() => told.push(`removed ${entry.key}`)),
        },
      };

      const pool = yield* entityPool({ mintKey: () => "key-1", replayRefused: Effect.void, store });
      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* pool.write(rename, "Triage issues");

      if (after === "resend") yield* pool.resend;

      if (after === "letGoQueued") yield* pool.letGoQueued;

      yield* settled;

      assert.deepEqual(told, [
        "added key-1 Triage issues",
        ...answers.map((answer) => `sent ${answer}`),
        "removed key-1",
      ]);
    }).pipe(Effect.scoped),
);

it.effect(
  "a waiting write sent again goes only once the earlier writes on its keys still out are answered, and after them where they come back unanswered",
  () =>
    Effect.gen(function* () {
      const sent: string[] = [];
      const gate = yield* Deferred.make<void>();
      const unanswered = new Set(["Deploy 0", "Triage unread"]);

      const rename: WriteDeclaration<Row, FieldChange<Row>, Row, string> = {
        kind: ROW,
        keys: (row) => [row.id],
        change: (row) => () => ({ name: row.name }),
        send: (row) =>
          Effect.gen(function* () {
            sent.push(row.name);

            if (row.name === "Triage unread") yield* Deferred.await(gate);

            if (unanswered.delete(row.name)) {
              return { refused: "not renamed", unanswered: true as const };
            }

            return { answer: "renamed", txid: undefined };
          }),
        queue: {
          name: "rename",
          input: Schema.Struct({ id: Schema.String, name: Schema.String, runs: Schema.Number }),
          queued: () => "waits",
        },
      };

      const pool = yield* entityPool({ mintKey: () => "key", replayRefused: Effect.void });

      // The first write on row 1 is sent and held in flight, the second waits on it to be sent; one on row 2 then waits, so the third on row 1 is laid behind it and sent again from there.
      const inFlight = yield* Effect.forkChild(
        pool.write(rename, { id: "1", name: "Triage unread", runs: 0 }),
      );

      const second = yield* Effect.forkChild(
        pool.write(rename, { id: "1", name: "Triage starred", runs: 0 }),
      );

      yield* settled;
      yield* pool.write(rename, { id: "2", name: "Deploy 0", runs: 0 });
      yield* pool.write(rename, { id: "1", name: "Triage read", runs: 0 });
      yield* settled;
      const whileInFlight = [...sent];
      yield* Deferred.succeed(gate, undefined);
      yield* Fiber.join(inFlight);
      yield* Fiber.join(second);
      yield* pool.resend;
      yield* settled;

      assert.deepEqual(whileInFlight, ["Triage unread", "Deploy 0", "Deploy 0"]);
      assert.deepEqual(sent.slice(whileInFlight.length), [
        "Triage unread",
        "Triage starred",
        "Triage read",
      ]);
      assert.deepEqual(pool.queued(), []);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write that cannot wait, asked behind a write on its keys still waiting, goes only once that one reaches the service",
  () =>
    Effect.gen(function* () {
      const sent: string[] = [];
      const reachable = { now: false };

      const resolve: WriteDeclaration<Row, FieldChange<Row>, Row, string> = {
        kind: ROW,
        keys: (row) => [row.id],
        change: (row) => () => ({ name: row.name }),
        send: (row) =>
          Effect.sync(() => {
            sent.push(row.name);

            return reachable.now
              ? { answer: "resolved", txid: undefined }
              : { refused: "not resolved", unanswered: true as const };
          }),
        queue: {
          name: "resolve",
          input: Schema.Struct({ id: Schema.String, name: Schema.String, runs: Schema.Number }),
          queued: () => "waits",
        },
      };

      // As an Undo of an Inbox Resolve is: sent at once, never kept to wait.
      const takeBack: WriteDeclaration<Row, FieldChange<Row>, Row, string> = {
        kind: ROW,
        keys: (row) => [row.id],
        change: (row) => () => ({ name: row.name }),
        send: (row) =>
          Effect.sync(() => {
            sent.push(row.name);

            return { answer: "taken back", txid: undefined };
          }),
      };

      const pool = yield* entityPool({ mintKey: () => "key", replayRefused: Effect.void });
      yield* pool.write(resolve, { id: "2", name: "Deploy resolved", runs: 0 });
      yield* pool.write(resolve, { id: "1", name: "Triage resolved", runs: 0 });
      yield* settled;

      const undo = yield* Effect.forkChild(
        pool.write(takeBack, { id: "1", name: "Triage open", runs: 0 }),
      );

      yield* settled;
      const whileWaiting = [...sent];
      reachable.now = true;
      yield* pool.resend;
      yield* Fiber.join(undo);
      yield* settled;

      assert.ok(!whileWaiting.includes("Triage open"), `sent ${whileWaiting.join(", ")}`);
      assert.deepEqual(sent.slice(whileWaiting.length), [
        "Deploy resolved",
        "Triage resolved",
        "Triage open",
      ]);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write asked while an earlier one on its keys is in flight is sent behind it, with no resend asked, where that one comes back unanswered",
  () =>
    Effect.gen(function* () {
      const sent: string[] = [];
      const gate = yield* Deferred.make<void>();
      const unanswered = new Set(["Triage unread"]);

      const mark: WriteDeclaration<Row, FieldChange<Row>, Row, string> = {
        kind: ROW,
        keys: (row) => [row.id],
        change: (row) => () => ({ name: row.name }),
        send: (row) =>
          Effect.gen(function* () {
            sent.push(row.name);

            if (row.name === "Triage unread" && unanswered.has(row.name)) {
              yield* Deferred.await(gate);
            }

            if (unanswered.delete(row.name)) {
              return { refused: "not marked", unanswered: true as const };
            }

            return { answer: "marked", txid: undefined };
          }),
        queue: {
          name: "mark",
          input: Schema.Struct({ id: Schema.String, name: Schema.String, runs: Schema.Number }),
          queued: () => "waits",
        },
      };

      const pool = yield* entityPool({ mintKey: () => "key", replayRefused: Effect.void });

      const first = yield* Effect.forkChild(
        pool.write(mark, { id: "1", name: "Triage unread", runs: 0 }),
      );

      const second = yield* Effect.forkChild(
        pool.write(mark, { id: "1", name: "Triage read", runs: 0 }),
      );

      yield* settled;
      yield* Deferred.succeed(gate, undefined);
      yield* Fiber.join(first);
      yield* Fiber.join(second);
      yield* settled;

      assert.deepEqual(sent, ["Triage unread", "Triage unread", "Triage read"]);
      assert.deepEqual(pool.queued(), []);
    }).pipe(Effect.scoped),
);
