import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { createLiveQueryCollection } from "@tanstack/db";
import { Deferred, Duration, Effect, Exit, Fiber, Schema, Scope } from "effect";
import { TestClock } from "effect/testing";
import {
  anyBeside,
  anyWrite,
  type EntityPool,
  entityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  type KeptAnswer,
  type KeptLoad,
  type KeptRead,
  type PoolRead,
  type PoolStore,
  QUEUE_BOUND,
  QUEUED_ON_RESET,
  type QueuedEntry,
  type RowKind,
  type WriteDeclaration,
} from "./entity-pool.js";
import type { InvalidationEvent } from "./invalidation-bus.js";
import { ephemeral, NOT_KEPT } from "./read-keeping.js";
import { SentSendTrace } from "./send-trace.js";
import { SyncTelemetry } from "./telemetry.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";

const rowSchema = Schema.Struct({ id: Schema.String, name: Schema.String, runs: Schema.Number });

type Row = typeof rowSchema.Type;

const ROW = fieldKind((row: Row) => row.id);

const ENDLESS = {
  mintKey: () => "key-1",
  replayedForMs: Number.POSITIVE_INFINITY,
  replayRefused: Effect.void,
};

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

      const options = {
        mintKey: () => "key-1",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      };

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
      assert.deepEqual(kept, [{ name: "rename", key: "key-1", input: "Triage issues", laidAt: 0 }]);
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
  "each waiting write is sent again under the trace it was asked in, never the one that woke the queue, and its entry holds no trace",
  () =>
    Effect.gen(function* () {
      const reachable = { now: false };
      const sent: unknown[] = [];

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: (name) => [name],
        change: (name) => () => ({ name }),
        send: (name) =>
          Effect.map(SentSendTrace, (trace) => {
            sent.push([name, trace?.sentryTrace]);

            return reachable.now
              ? { answer: "renamed", txid: undefined }
              : { refused: "not renamed", unanswered: true as const };
          }),
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const pool = yield* entityPool({
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([]);

      const asked = (name: string, sentryTrace: string) =>
        Effect.provideService(pool.write(rename, name), SentSendTrace, { sentryTrace });

      yield* asked("traced", "trace-1");
      yield* pool.write(rename, "untraced");
      yield* settled;
      const kept = JSON.stringify(pool.queued());
      sent.splice(0);
      reachable.now = true;
      yield* asked("waking", "trace-2");
      yield* settled;

      assert.deepEqual(sent, [
        ["traced", "trace-1"],
        ["untraced", undefined],
        ["waking", "trace-2"],
      ]);
      assert.ok(!kept.includes("trace-1"));
    }).pipe(Effect.scoped),
);

it.effect(
  "a held write the service refuses on its resend is told to its caller alone, never as a refusal no one heard",
  () =>
    Effect.gen(function* () {
      const reachable = { now: false };
      const told = { now: 0 };

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: () =>
          Effect.succeed(
            reachable.now
              ? { refused: "not renamed" }
              : { refused: "unanswered", unanswered: true as const },
          ),
        queue: { name: "rename", input: Schema.String, queued: () => "waits", holds: () => true },
      };

      const pool = yield* entityPool({
        mintKey: () => "key-1",
        replayRefused: Effect.sync(() => {
          told.now += 1;
        }),
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      const answered = yield* Effect.forkChild(pool.write(rename, "Triage issues"));
      yield* settled;
      reachable.now = true;
      yield* pool.resend;

      assert.equal(yield* Fiber.join(answered), "not renamed");
      assert.equal(told.now, 0);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write made before the store stood is drawn at once over the writes laid back from it, and kept and sent only behind them once it stands",
  () =>
    Effect.gen(function* () {
      const stood = yield* Deferred.make<void>();
      const sent: string[] = [];
      const added: string[] = [];

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (name) =>
          Effect.sync(() => {
            sent.push(name);

            return { answer: "renamed", txid: undefined };
          }),
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const store: PoolStore = {
        outbox: {
          added: (entry) => Effect.sync(() => void added.push(entry.key)),
          removed: () => Effect.void,
          replaced: () => Effect.void,
        },
        stood: Deferred.await(stood),
      };

      const pool = yield* entityPool({
        mintKey: () => "key-new",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
        store,
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      const renamed = yield* Effect.forkChild(pool.write(rename, "Invitations"));
      yield* settled;
      const drawnWaiting = list.rows.rows();
      const keptWaiting = [...added];

      yield* pool.requeue(
        [{ name: "rename", key: "key-kept", input: "Invites", laidAt: 0 }],
        [anyWrite(rename)],
      );

      const drawnLaidBack = list.rows.rows();
      yield* Deferred.succeed(stood, undefined);
      yield* pool.resend;
      yield* Fiber.join(renamed);

      assert.deepEqual(drawnWaiting, [{ id: "1", name: "Invitations", runs: 0 }]);
      assert.deepEqual(keptWaiting, []);
      assert.deepEqual(drawnLaidBack, [{ id: "1", name: "Invitations", runs: 0 }]);
      assert.deepEqual(added, ["key-new"]);
      assert.deepEqual(sent, ["Invites", "Invitations"]);
    }).pipe(Effect.scoped),
);

function renamedOver(store: PoolStore, answers: "renamed" | "unanswered" = "renamed") {
  return Effect.gen(function* () {
    const sent: string[] = [];

    const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
      kind: ROW,
      keys: () => ["1"],
      change: (name) => () => ({ name }),
      send: (name) =>
        Effect.sync(() => {
          sent.push(name);

          return answers === "renamed"
            ? { answer: "renamed", txid: undefined }
            : { refused: "not renamed", unanswered: true as const };
        }),
      queue: {
        name: "rename",
        input: Schema.String,
        queued: () => "waits",
        coalesced: (_queued, next) => next,
      },
    };

    const pool = yield* entityPool({
      mintKey: () => "key-new",
      replayedForMs: Number.POSITIVE_INFINITY,
      replayRefused: Effect.void,
      store,
    });

    const list = yield* standing(pool);
    yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);

    const laidBack = pool.requeue(
      [{ name: "rename", key: "key-kept", input: "Invites", laidAt: 0 }],
      [anyWrite(rename)],
    );

    return { pool, rename, list, sent, laidBack };
  });
}

const OUTBOX_UNHEARD = {
  added: () => Effect.void,
  removed: () => Effect.void,
  replaced: () => Effect.void,
};

it.effect(
  "a write drawn before the store stood and let go while it is kept leaves nothing drawn or kept",
  () =>
    Effect.gen(function* () {
      const removed: string[] = [];

      const { pool, rename, list } = yield* renamedOver({
        outbox: {
          ...OUTBOX_UNHEARD,
          added: () => Effect.never,
          removed: (entry) => Effect.sync(() => void removed.push(entry.key)),
        },
        stood: Effect.void,
      });

      const renamed = yield* Effect.forkChild(pool.write(rename, "Invitations"));
      yield* settled;
      yield* Fiber.interrupt(renamed);

      assert.deepEqual(list.rows.rows(), [{ id: "1", name: "Triage", runs: 0 }]);
      assert.deepEqual(removed, ["key-new"]);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write drawn before the store stood that joins one laid back from it stays drawn as it joins",
  () =>
    Effect.gen(function* () {
      const stood = yield* Deferred.make<void>();
      const replacing = yield* Deferred.make<void>();

      const { pool, rename, list, laidBack } = yield* renamedOver({
        outbox: { ...OUTBOX_UNHEARD, replaced: () => Deferred.await(replacing) },
        stood: Deferred.await(stood),
      });

      yield* Effect.forkChild(pool.write(rename, "Invitations"));
      yield* settled;
      yield* laidBack;
      yield* Deferred.succeed(stood, undefined);
      yield* settled;
      const joining = list.rows.rows();
      yield* Deferred.succeed(replacing, undefined);

      assert.deepEqual(joining, [{ id: "1", name: "Invitations", runs: 0 }]);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write laid back from the store after a write that no longer waits on it is drawn over it, as it is sent after it",
  () =>
    Effect.gen(function* () {
      const { pool, rename, list, sent, laidBack } = yield* renamedOver(
        { outbox: OUTBOX_UNHEARD, stood: Effect.void },
        "unanswered",
      );

      yield* pool.write(rename, "Invitations");
      yield* laidBack;

      assert.deepEqual(sent, ["Invitations"]);
      assert.deepEqual(list.rows.rows(), [{ id: "1", name: "Invites", runs: 0 }]);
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

      const pool = yield* entityPool({
        mintKey: () => "key-new",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const kept = Array.from({ length: QUEUE_BOUND + 1 }, (_, at) => ({
        name: "rename",
        key: `key-${at}`,
        input: `Triage ${at}`,
        laidAt: 0,
      }));

      yield* pool.requeue(kept, [anyWrite(rename)]);
      const sentLayingBack = [...sent];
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
        replayedForMs: Number.POSITIVE_INFINITY,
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

it.effect(
  "a waiting write a week old is let go as refused and told, never sent again, by a pool that names no replay age",
  () =>
    Effect.gen(function* () {
      const reachable = { now: false };
      const sent: string[] = [];
      const refusedCount = { now: 0 };

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (name) =>
          Effect.sync(() => {
            sent.push(name);

            return reachable.now
              ? { answer: "renamed", txid: undefined }
              : { refused: "not renamed", unanswered: true as const };
          }),
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayRefused: Effect.sync(() => {
          refusedCount.now += 1;
        }),
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* pool.write(rename, "Triage issues");
      yield* settled;
      yield* TestClock.adjust(Duration.days(7));
      reachable.now = true;
      yield* pool.resend;
      yield* settled;

      assert.deepEqual(sent, ["Triage issues"]);
      assert.equal(refusedCount.now, 1);
      assert.deepEqual(pool.queued(), []);
      assert.deepEqual(list.rows.rows(), [{ id: "1", name: "Triage", runs: 0 }]);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write laid back past its replay age is let go as refused and told, never drawn or queued",
  () =>
    Effect.gen(function* () {
      const refusedCount = { now: 0 };

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: () => Effect.succeed({ refused: "not renamed", unanswered: true as const }),
        queue: { name: "rename", input: Schema.String, queued: () => "waits" },
      };

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayedForMs: 1_000,
        replayRefused: Effect.sync(() => {
          refusedCount.now += 1;
        }),
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* TestClock.adjust(Duration.millis(1_000));
      yield* pool.requeue(
        [{ name: "rename", key: "key-old", input: "Triage issues", laidAt: 0 }],
        [anyWrite(rename)],
      );
      yield* settled;

      assert.equal(refusedCount.now, 1);
      assert.deepEqual(pool.queued(), []);
      assert.deepEqual(list.rows.rows(), [{ id: "1", name: "Triage", runs: 0 }]);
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
      replayedForMs: Number.POSITIVE_INFINITY,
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
      replayedForMs: Number.POSITIVE_INFINITY,
      replayRefused: Effect.void,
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

it.effect(
  "a write its declaration lets coalesce, asked while one on the same keys waits, joins it as one entry kept through a relaunch and sent once, and both callers hear its answer",
  () =>
    Effect.gen(function* () {
      const reachable = { now: false };
      const sent: string[] = [];
      const kept = new Map<string, QueuedEntry>();

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (name, { key }) =>
          Effect.sync(() => {
            sent.push(`${String(key)} ${name}`);

            return reachable.now
              ? { answer: `renamed ${name}`, txid: undefined }
              : { refused: "not renamed", unanswered: true as const };
          }),
        queue: {
          name: "rename",
          input: Schema.String,
          queued: () => "waits",
          holds: () => true,
          coalesced: (queued, next) => `${queued} + ${next}`,
        },
      };

      const store: PoolStore = {
        outbox: {
          added: (entry) => Effect.sync(() => kept.set(entry.key, entry)),
          removed: (entry) => Effect.sync(() => kept.delete(entry.key)),
          replaced: (entry) => Effect.sync(() => kept.set(entry.key, entry)),
        },
      };

      const options = {
        mintKey: () => "key-1",
        replayRefused: Effect.void,
        replayedForMs: Number.POSITIVE_INFINITY,
        store,
      };

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(entityPool(options));
      const list = yield* Scope.provide(quit)(standing(before));
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* Effect.forkChild(Scope.provide(quit)(before.write(rename, "first")));
      yield* settled;
      yield* Effect.forkChild(Scope.provide(quit)(before.write(rename, "second")));
      yield* settled;
      const drawn = list.rows.rows();
      yield* Scope.close(quit, Exit.void);
      const queued = [...kept.values()];

      const after = yield* entityPool(options);
      yield* standing(after);
      yield* after.requeue(queued, [anyWrite(rename)]);
      reachable.now = true;
      yield* after.resend;
      yield* settled;

      assert.deepEqual(drawn, [{ id: "1", name: "first + second", runs: 0 }]);
      assert.deepEqual(queued, [
        { name: "rename", key: "key-1", input: "first + second", laidAt: 0 },
      ]);
      assert.deepEqual(sent, ["key-1 first", "key-1 first + second"]);
      assert.deepEqual([...kept], []);
    }).pipe(Effect.scoped),
);

it.effect(
  "a write whose declaration declines to join one already sent queues as its own, and the writes after it join it until it is sent",
  () =>
    Effect.gen(function* () {
      const reachable = { now: false };
      const sent: string[] = [];

      const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
        kind: ROW,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (name) =>
          Effect.sync(() => {
            sent.push(name);

            return reachable.now
              ? { answer: `renamed ${name}`, txid: undefined }
              : { refused: "not renamed", unanswered: true as const };
          }),
        queue: {
          name: "rename",
          input: Schema.String,
          queued: () => "waits",
          holds: () => true,
          coalesced: (queued, next, { sent: reached }) =>
            reached ? undefined : `${queued} + ${next}`,
        },
      };

      let minted = 0;
      const mintKey = () => `key-${++minted}`;

      const pool = yield* entityPool({
        mintKey,
        replayRefused: Effect.void,
        replayedForMs: Number.POSITIVE_INFINITY,
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);

      const asked = yield* Effect.forEach(["first", "second", "third"], (name) =>
        Effect.tap(Effect.forkChild(pool.write(rename, name)), () => settled),
      );

      reachable.now = true;
      yield* pool.resend;
      yield* settled;

      assert.deepEqual(
        sent.filter((name) => name !== "first"),
        ["second + third"],
      );
      assert.deepEqual(yield* Effect.forEach(asked, Fiber.join), [
        "renamed first",
        "renamed second + third",
        "renamed second + third",
      ]);
    }).pipe(Effect.scoped),
);

function coalescingRename(reachable: { now: boolean }, sent: string[]) {
  const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
    kind: ROW,
    keys: () => ["1"],
    change: (name) => () => ({ name }),
    send: (name) =>
      Effect.sync(() => {
        sent.push(name);

        return reachable.now
          ? { answer: `renamed ${name}`, txid: undefined }
          : { refused: "not renamed", unanswered: true as const };
      }),
    queue: {
      name: "rename",
      input: Schema.String,
      queued: (name) => `waits ${name}`,
      holds: () => true,
      coalesced: (queued, next) => `${queued} + ${next}`,
    },
  };

  return rename;
}

it.effect(
  "a write asked once a resend of the waiting one was answered, while that one still leaves the store, goes as a write of its own",
  () =>
    Effect.gen(function* () {
      const reachable = { now: false };
      const sent: string[] = [];
      const leaving = yield* Deferred.make<void>();
      const rename = coalescingRename(reachable, sent);

      const store: PoolStore = {
        outbox: {
          added: () => Effect.void,
          removed: () => Deferred.await(leaving),
          replaced: () => Effect.void,
        },
      };

      const pool = yield* entityPool({
        ...ENDLESS,
        store,
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* Effect.forkChild(pool.write(rename, "first"));
      yield* settled;
      reachable.now = true;
      yield* Effect.forkChild(pool.resend);
      yield* settled;
      const second = yield* Effect.forkChild(pool.write(rename, "second"));
      yield* settled;
      yield* Deferred.succeed(leaving, undefined);

      assert.equal(yield* Fiber.join(second), "renamed second");
      assert.deepEqual(sent, ["first", "first", "second"]);
    }).pipe(Effect.scoped),
);

it.effect(
  "a coalesced write let go before it is sent answers each caller with its own queued answer",
  () =>
    Effect.gen(function* () {
      const rename = coalescingRename({ now: false }, []);

      const pool = yield* entityPool(ENDLESS);

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      const first = yield* Effect.forkChild(pool.write(rename, "first"));
      yield* settled;
      const second = yield* Effect.forkChild(pool.write(rename, "second"));
      yield* settled;
      yield* pool.resetReplica(QUEUED_ON_RESET.DISCARDED);

      assert.deepEqual(
        [yield* Fiber.join(first), yield* Fiber.join(second)],
        ["waits first", "waits second"],
      );
    }).pipe(Effect.scoped),
);

const OUTBOX_CASES = [
  { stands: "settles as the service takes it at once", answers: ["took"], after: "nothing" },
  { stands: "settles once sent again", answers: ["silent", "took"], after: "resend" },
  { stands: "is refused once sent again", answers: ["silent", "refused"], after: "resend" },
  { stands: "is discarded", answers: ["silent"], after: "reset" },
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
          replaced: (entry) =>
            Effect.sync(() => told.push(`replaced ${entry.key} ${String(entry.input)}`)),
        },
      };

      const pool = yield* entityPool({
        ...ENDLESS,
        store,
      });

      const list = yield* standing(pool);
      yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
      yield* pool.write(rename, "Triage issues");

      if (after === "resend") yield* pool.resend;

      if (after === "reset") yield* pool.resetReplica(QUEUED_ON_RESET.DISCARDED);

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

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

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

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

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

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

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
        confirmation: () => () => Deferred.await(confirmed),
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

it.effect("a coalesced write redraws its change beside it from the input it now carries", () =>
  Effect.gen(function* () {
    const pool = yield* entityPool(ENDLESS);

    const list = yield* standing(pool);

    const tags: HeldRows<Row> = yield* pool.stand(TAG, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.HOLDER),
    });

    yield* list.rows.answer([{ id: "1", name: "Triage", runs: 0 }]);
    yield* tags.answer([{ id: "t", name: "open", runs: 0 }]);

    const rename: WriteDeclaration<Row, FieldChange<Row>, string, string> = {
      kind: ROW,
      keys: () => ["1"],
      change: (name) => () => ({ name }),
      send: () => Effect.succeed({ refused: "unanswered", unanswered: true as const }),
      queue: {
        name: "rename",
        input: Schema.String,
        queued: () => "waits",
        coalesced: (queued, next) => `${queued} + ${next}`,
      },
      beside: () => [
        anyBeside({
          kind: TAG,
          keys: () => ["t"],
          change: (name: string) => () => ({ name }),
          confirmedBy: () => undefined,
        }),
      ],
    };

    yield* pool.write(rename, "first");
    yield* pool.write(rename, "second");
    yield* settled;

    assert.equal(tags.rows()[0]?.name, "first + second");
  }).pipe(Effect.scoped),
);

it.effect(
  "an index a kind builds later waits for the first draw, then builds once the delay after it runs",
  () =>
    Effect.gen(function* () {
      const drawn = yield* Deferred.make<void>();

      const pool = yield* entityPool({
        mintKey: () => "key",
        replayRefused: Effect.void,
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
      replayRefused: Effect.void,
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
  queue: { name: "rename", input: Schema.String, queued: () => "waits" },
});

const TRIAGE: Row = { id: "1", name: "Triage", runs: 0 };

function resettable(forget: Effect.Effect<void> = Effect.void) {
  return entityPool({
    ...ENDLESS,
    store: { forget },
  });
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

      yield* pool.resetReplica(QUEUED_ON_RESET.DISCARDED);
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

it.effect("a queued write refuses a reset that sends first, until it is sent", () =>
  Effect.gen(function* () {
    const reachable = { now: false };
    const forgotten = { times: 0 };

    const pool = yield* resettable(
      Effect.sync(() => {
        forgotten.times += 1;
      }),
    );

    const rename = renameOver(() =>
      Effect.sync(() =>
        reachable.now
          ? { answer: "renamed", txid: undefined }
          : { refused: "not renamed", unanswered: true as const },
      ),
    );

    const list = yield* standing(pool);
    yield* list.rows.answer([TRIAGE]);
    yield* pool.write(rename, "Triage issues");

    const refused = yield* Effect.flip(pool.resetReplica(QUEUED_ON_RESET.SENT_FIRST));
    assert.equal(refused._tag, "ReplicaWritesWaiting");
    assert.equal(pool.queued().length, 1);
    assert.deepEqual(list.rows.rows(), [{ ...TRIAGE, name: "Triage issues" }]);
    assert.equal(forgotten.times, 0);

    reachable.now = true;
    yield* pool.resetReplica(QUEUED_ON_RESET.SENT_FIRST);
    assert.deepEqual(pool.queued(), []);
    assert.deepEqual(list.rows.rows(), []);
    assert.equal(forgotten.times, 1);
  }).pipe(Effect.scoped),
);

it.effect(
  "a write on its way when the replica is reset never waits in the next account's queue",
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

              return { refused: "not renamed", unanswered: true as const };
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

      const refused = yield* Effect.flip(pool.resetReplica(QUEUED_ON_RESET.SENT_FIRST));
      assert.equal(refused._tag, "ReplicaWritesWaiting");

      yield* pool.resetReplica(QUEUED_ON_RESET.DISCARDED);
      yield* pool.write(
        renameOver(() => Effect.succeed({ refused: "not renamed", unanswered: true as const })),
        "next account's",
      );
      yield* Deferred.succeed(leaving, undefined);
      yield* Fiber.await(first);
      yield* Fiber.await(second);
      yield* settled;

      assert.deepEqual(sent, ["first"]);
      assert.deepEqual(
        pool.queued().map(({ input }) => input),
        ["next account's"],
      );
    }).pipe(Effect.scoped),
);

const WRITES_OUT = [
  { write: "a write that never queues", queues: false },
  { write: "a write that may queue", queues: true },
] as const;

it.effect.each(WRITES_OUT)(
  "$write answered after a reset leaves the next account's row alone, and one behind it is never sent",
  ({ queues }) =>
    Effect.gen(function* () {
      const pool = yield* resettable();
      const leaving = yield* Deferred.make<void>();
      const sent: string[] = [];

      const rename = (name: string) => {
        const { queue, ...declared } = renameOver(() =>
          Effect.gen(function* () {
            sent.push(name);
            yield* Deferred.await(leaving);

            return { answer: "renamed", txid: undefined };
          }),
        );

        return pool.write(queues && queue !== undefined ? { ...declared, queue } : declared, name);
      };

      const list = yield* standing(pool);
      yield* list.rows.answer([TRIAGE]);
      const first = yield* Effect.forkChild(rename("first"));
      yield* settled;
      const second = yield* Effect.forkChild(rename("second"));
      yield* settled;

      yield* pool.resetReplica(QUEUED_ON_RESET.DISCARDED);
      yield* list.rows.answer([TRIAGE]);
      yield* Deferred.succeed(leaving, undefined);
      yield* Fiber.await(first);
      yield* Fiber.await(second);
      yield* settled;

      assert.deepEqual(sent, ["first"]);
      assert.deepEqual(list.rows.rows(), [TRIAGE]);
      assert.deepEqual(pool.queued(), []);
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
      const pool = yield* entityPool(ENDLESS);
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

      yield* pool.resetReplica(QUEUED_ON_RESET.DISCARDED);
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

const COUNTED = "tasks.rename";

const countedRename = (
  send: WriteDeclaration<Row, FieldChange<Row>, Row, string>["send"],
): WriteDeclaration<Row, FieldChange<Row>, Row, string> => ({
  ...RENAMES,
  send,
  queue: { name: COUNTED, input: rowSchema, queued: () => "waits" },
});

const unansweredRename = { refused: "not renamed", unanswered: true as const };

it.effect(
  "a write is timed from asked to sent, sent to answered, and answered to confirmed, and its resend and the queue's depth are counted",
  () =>
    Effect.gen(function* () {
      const telemetry = recordingTelemetry();
      const reachable = { now: false };

      const pool = yield* Effect.provideService(entityPool(ENDLESS), SyncTelemetry, telemetry.sink);

      const list = yield* pool.stand(ROW, {
        redraw: () => Effect.void,
        confirmation: () => () => Effect.sleep(Duration.millis(50)),
        kept: ephemeral(NOT_KEPT.HOLDER),
      });

      yield* list.answer([TRIAGE]);

      const rename = countedRename(() =>
        reachable.now
          ? Effect.delay(Effect.succeed({ answer: "renamed", txid: "7" }), Duration.millis(30))
          : Effect.succeed(unansweredRename),
      );

      yield* pool.write(rename, { ...TRIAGE, name: "Shipped" });
      yield* TestClock.adjust(Duration.seconds(1));
      reachable.now = true;
      yield* Effect.forkChild(pool.resend);
      yield* settled;
      yield* TestClock.adjust(Duration.millis(30));
      yield* settled;
      assert.deepEqual(telemetry.of("sync.outbox.ack_to_reconcile"), []);
      yield* TestClock.adjust(Duration.millis(50));
      yield* settled;

      const attributes = { write: COUNTED };

      const expected = {
        "sync.outbox.enqueue_to_send": [1_000],
        "sync.outbox.send_to_ack": [30],
        "sync.outbox.ack_to_reconcile": [50],
        "sync.outbox.retries": [1],
        "sync.outbox.dead_letters": [],
      };

      for (const [name, values] of Object.entries(expected)) {
        assert.deepEqual(
          telemetry.of(name),
          values.map((value) => ({ name, value, attributes })),
        );
      }

      assert.deepEqual(
        telemetry.of("sync.outbox.depth").map(({ value }) => value),
        [1, 0],
      );
    }).pipe(Effect.scoped),
);

it.effect(
  "a write that resends within its own send is timed from the resend the service took",
  () =>
    Effect.gen(function* () {
      const telemetry = recordingTelemetry();
      const pool = yield* Effect.provideService(entityPool(ENDLESS), SyncTelemetry, telemetry.sink);

      const rename = countedRename((_row, { resending }) =>
        Effect.sleep(Duration.seconds(2)).pipe(
          Effect.andThen(resending),
          Effect.andThen(Effect.sleep(Duration.millis(30))),
          Effect.as({ answer: "renamed", txid: undefined }),
        ),
      );

      const write = yield* Effect.forkChild(pool.write(rename, TRIAGE));
      yield* settled;
      yield* TestClock.adjust(Duration.millis(2_030));
      yield* Fiber.join(write);

      const valuesOf = (name: string) => telemetry.of(name).map(({ value }) => value);
      assert.deepEqual(valuesOf("sync.outbox.enqueue_to_send"), [2_000]);
      assert.deepEqual(valuesOf("sync.outbox.send_to_ack"), [30]);
      assert.deepEqual(valuesOf("sync.outbox.retries"), [1]);
    }).pipe(Effect.scoped),
);

it.effect("a write that joins a waiting one is counted, and a name off the list is not sent", () =>
  Effect.gen(function* () {
    const telemetry = recordingTelemetry();
    const pool = yield* Effect.provideService(entityPool(ENDLESS), SyncTelemetry, telemetry.sink);
    const rename = coalescingRename({ now: false }, []);

    yield* Effect.forkChild(pool.write(rename, "first"));
    yield* settled;
    yield* Effect.forkChild(pool.write(rename, "second"));
    yield* settled;

    assert.deepEqual(telemetry.of("sync.outbox.coalesced"), [
      { name: "sync.outbox.coalesced", value: 1, attributes: { write: "unlisted" } },
    ]);
  }).pipe(Effect.scoped),
);

const keptRename = (id: string): QueuedEntry => ({
  name: COUNTED,
  key: `key-${id}`,
  input: { ...TRIAGE, id },
  laidAt: 0,
});

const DEAD_LETTER_CASES = [
  {
    reason: "refused",
    lost: "the service refuses once sent again",
    age: 400,
    lose: (pool: EntityPool, answers: { refused: boolean }) =>
      Effect.gen(function* () {
        const rename = countedRename(() =>
          Effect.succeed(answers.refused ? { refused: "not renamed" } : unansweredRename),
        );

        yield* pool.write(rename, TRIAGE);
        yield* TestClock.adjust(Duration.millis(400));
        answers.refused = true;
        yield* pool.resend;
      }),
  },
  {
    reason: "lapsed",
    lost: "waits past its replay age",
    age: 1_000,
    lose: (pool: EntityPool) =>
      Effect.gen(function* () {
        yield* pool.write(
          countedRename(() => Effect.succeed(unansweredRename)),
          TRIAGE,
        );
        yield* TestClock.adjust(Duration.seconds(1));
        yield* pool.resend;
      }),
  },
  {
    reason: "lapsed",
    lost: "is laid back past its replay age",
    age: 1_000,
    lose: (pool: EntityPool) =>
      Effect.gen(function* () {
        const rename = countedRename(() => Effect.succeed(unansweredRename));
        yield* TestClock.adjust(Duration.seconds(1));
        yield* pool.requeue([keptRename("1")], [anyWrite(rename)]);
      }),
  },
  {
    reason: "overflow",
    lost: "goes unanswered with the queue full",
    age: 20,
    lose: (pool: EntityPool) =>
      Effect.gen(function* () {
        const rename = countedRename(() =>
          Effect.delay(Effect.succeed(unansweredRename), Duration.millis(20)),
        );

        const full = Array.from({ length: QUEUE_BOUND }, (_, at) => keptRename(`full-${at}`));
        yield* pool.requeue(full, [anyWrite(rename)]);
        const write = yield* Effect.forkChild(pool.write(rename, TRIAGE));
        yield* settled;
        yield* TestClock.adjust(Duration.millis(20));
        assert.equal(yield* Fiber.join(write), "not renamed");
      }),
  },
] as const;

it.effect.each(DEAD_LETTER_CASES)(
  "a write that $lost is counted once as $reason with its age",
  ({ reason, age, lose }) =>
    Effect.gen(function* () {
      const telemetry = recordingTelemetry();

      const pool = yield* Effect.provideService(
        entityPool({ ...ENDLESS, replayedForMs: 1_000 }),
        SyncTelemetry,
        telemetry.sink,
      );

      yield* lose(pool, { refused: false });
      yield* settled;

      const attributes = { write: COUNTED, reason };
      assert.deepEqual(telemetry.of("sync.outbox.dead_letters"), [
        { name: "sync.outbox.dead_letters", value: 1, attributes },
      ]);
      assert.deepEqual(telemetry.of("sync.outbox.dead_letter_age"), [
        { name: "sync.outbox.dead_letter_age", value: age, attributes },
      ]);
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
