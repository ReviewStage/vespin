import assert from "node:assert/strict";
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, StatementSync } from "node:sqlite";
import { it } from "@effect/vitest";
import { SentSendTrace } from "@repo/features/sentry-tracing";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  anyWrite,
  entityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  NOT_KEPT,
  type QueuedEntry,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Layer, Schema, type Scope, Stream } from "effect";
import { afterEach, vi } from "vitest";
import { accountCollections } from "./account-database.js";
import { DEVICE_KEPT_KINDS } from "./device-stored.js";
import { keptWordsInMemory } from "./kept-words.js";
import { type LocalStoreBackendSeam, localCopy } from "./local-copy.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { accountDatabaseAt } from "./node/node-sqlite-driver.js";
import { localPlatform } from "./testing/local-store.js";

const ACCOUNT = "account-1";

afterEach(() => vi.restoreAllMocks());

const TASK_LIST = { read: "taskList", kind: "task", workspace: "w1" } as const;

const TASK = { id: "t1", name: "First" };

const SAID = { messageId: "message-1", threadId: "thread-1", words: "ship it" };

const queued = (key: string): QueuedEntry => ({
  name: "tasks.rename",
  key,
  input: { taskId: key },
  laidAt: 5,
});

const draftOf = (task: string, draft: string) => ({ id: task, draft, base: "", current: "" });

type Opened = Effect.Success<ReturnType<LocalStoreBackendSeam["open"]>>;

const queuesOf = ({ queues }: Opened) =>
  queues === undefined ? Effect.die("the store keeps no queues") : Effect.succeed(queues);

const driverOf = (accountDatabase: boolean, replacesLocal = false) =>
  Layer.effect(
    LocalDatabaseDriver,
    Effect.map(LocalDatabaseDriver, (node) => ({
      ...node,
      ...(node.collections === undefined
        ? undefined
        : { collections: { ...node.collections, kept: DEVICE_KEPT_KINDS } }),
      account: {
        chosen: () => Promise.resolve(accountDatabase),
        ...(replacesLocal ? { replacesLocal } : undefined),
        open: accountDatabaseAt,
      },
    })),
  ).pipe(Layer.provideMerge(localPlatform));

const launched = (root: string, accountDatabase: boolean) => {
  const driver = driverOf(accountDatabase);

  return <A, Failure>(step: (opened: Opened) => Effect.Effect<A, Failure, Scope.Scope>) =>
    Effect.scoped(
      Effect.flatMap(sqliteBackend(root), (backend) => Effect.flatMap(backend.open(ACCOUNT), step)),
    ).pipe(Effect.provide(driver));
};

const wordsOf = ({ collections }: Opened) =>
  Effect.flatMap(collections, (kept) =>
    kept === undefined ? Effect.die("the store keeps no words") : Effect.succeed(kept.words),
  );

const added = (keys: readonly string[]) => (opened: Opened) =>
  Effect.flatMap(queuesOf(opened), ({ outbox }) =>
    Effect.forEach(keys, (key) => outbox.added(queued(key))),
  );

const keptBy = (opened: Opened) =>
  Effect.gen(function* () {
    const { outbox, refused, drafts } = yield* queuesOf(opened);
    const words = yield* wordsOf(opened);

    return {
      tasks: yield* opened.rows.loaded(TASK_LIST),
      outbox: (yield* outbox.restored).map(({ key }) => key),
      refused: yield* refused.kept,
      drafts: yield* drafts.restored,
      said: yield* Effect.promise(async () => [...(await words.threadsSaying(["ship"])).keys()]),
    };
  });

const filled = (opened: Opened) =>
  Effect.gen(function* () {
    const { refused, drafts } = yield* queuesOf(opened);

    yield* opened.rows.answered({
      ...TASK_LIST,
      upserted: [{ key: TASK.id, row: TASK }],
      deleted: [],
      held: { every: [TASK.id] },
      cursor: { syncId: "7" },
    });

    yield* added(["k1", "k2"])(opened);
    yield* refused.keep([{ said: "no" }]);
    yield* drafts.kept("task-1", JSON.stringify(draftOf("task-1", "Mine.")));
    const words = yield* wordsOf(opened);
    yield* Effect.promise(() => words.replaced([SAID]));
  });

const FILLED = {
  tasks: { rows: [TASK], cursor: { syncId: "7" } },
  outbox: ["k1", "k2"],
  refused: [{ said: "no" }],
  drafts: [draftOf("task-1", "Mine.")],
  said: [SAID.threadId],
};

const folderOf = (root: string) => join(root, "accounts", ACCOUNT);

it.live("opens on everything the three files kept, and leaves them on disk unchanged", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(filled);
    const earlier = ["local.sqlite", "collections.sqlite", "words.sqlite"];
    const bytes = () => earlier.map((name) => readFileSync(join(folderOf(root), name)));
    const before = bytes();

    assert.deepEqual(yield* launched(root, true)(keptBy), FILLED);
    assert.deepEqual(yield* launched(root, true)(keptBy), FILLED);
    assert.deepEqual(bytes(), before);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("rolls back and forward again with no queued write or draft lost, or sent twice", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(filled);

    yield* launched(
      root,
      true,
    )((opened) =>
      Effect.gen(function* () {
        const { outbox, refused, drafts } = yield* queuesOf(opened);
        yield* outbox.removed(queued("k1"));
        yield* outbox.added(queued("k3"));
        yield* refused.keep([]);
        yield* drafts.settled("task-1");
        yield* drafts.kept("task-2", JSON.stringify(draftOf("task-2", "Later.")));
      }),
    );

    const later = { refused: [], drafts: [draftOf("task-2", "Later.")] };
    const back = yield* launched(root, false)(keptBy);
    assert.deepEqual(back, { ...FILLED, ...later, outbox: ["k2", "k3"] });

    yield* launched(
      root,
      false,
    )((opened) =>
      Effect.gen(function* () {
        const { outbox } = yield* queuesOf(opened);
        yield* outbox.removed(queued("k2"));
        yield* outbox.added(queued("k4"));
      }),
    );

    const forward = yield* launched(root, true)(keptBy);
    assert.deepEqual(forward, { ...FILLED, ...later, outbox: ["k3", "k4"] });
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("reads the earlier queues under one attach, and only once they were used again", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(added(["k1"]));
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    const exec = vi.spyOn(DatabaseSync.prototype, "exec");
    const all = vi.spyOn(StatementSync.prototype, "all");
    const run = vi.spyOn(StatementSync.prototype, "run");

    const opened = Effect.gen(function* () {
      for (const spy of [prepare, exec, all, run]) spy.mockClear();

      const outbox = yield* launched(
        root,
        true,
      )((store) => Effect.flatMap(queuesOf(store), (queues) => queues.outbox.restored));

      const textOf = new Map(
        prepare.mock.calls.map(([sql], at) => [prepare.mock.results[at]?.value, sql]),
      );

      const ran = [
        ...[...all.mock.contexts, ...run.mock.contexts].map(
          (statement) => textOf.get(statement) ?? assert.fail("a statement ran unprepared"),
        ),
        ...exec.mock.calls.map(([sql]) => sql),
      ];

      return {
        outbox: outbox.map(({ key }) => key),
        queueReads: ran.filter((sql) => sql.includes("FROM other.outbox")).length,
        attaches: ran.filter((sql) => sql.startsWith("ATTACH")).length,
        cleanups: ran.filter((sql) => sql.startsWith("DELETE FROM held_read")).length,
      };
    });

    const CACHED_ATTACHES = 2;
    const skipped = { queueReads: 0, attaches: 0, cleanups: 0 };

    assert.deepEqual(yield* opened, {
      outbox: ["k1"],
      queueReads: 1,
      attaches: CACHED_ATTACHES + 1,
      cleanups: 1,
    });
    assert.deepEqual(yield* opened, { outbox: ["k1"], ...skipped });

    yield* launched(root, false)(added(["k2"]));
    const again = yield* opened;
    assert.deepEqual([again.outbox, again.queueReads, again.attaches], [["k1", "k2"], 1, 1]);
    assert.deepEqual(yield* opened, { outbox: ["k1", "k2"], ...skipped });
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("reads the earlier queues at a later launch when the first could not", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(added(["k1"]));
    const file = join(folderOf(root), "local.sqlite");
    const earlier = readFileSync(file);
    writeFileSync(file, "no database ".repeat(1_000));
    assert.deepEqual((yield* launched(root, true)(keptBy)).outbox, []);

    writeFileSync(file, earlier);
    assert.deepEqual((yield* launched(root, true)(keptBy)).outbox, ["k1"]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("makes no account file while the flag is off", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(filled);

    assert.equal(
      readdirSync(folderOf(root)).some((name) => name.startsWith("account.sqlite")),
      false,
    );
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

function pageOverwritten(file: string, table: string): void {
  const database = new DatabaseSync(file);
  database.exec("PRAGMA wal_checkpoint(TRUNCATE)");

  const page = database
    .prepare("SELECT rootpage FROM sqlite_master WHERE name = ?")
    .get(table)?.rootpage;

  const size = database.prepare("PRAGMA page_size").get()?.page_size;
  database.close();
  const bytes = readFileSync(file);
  bytes.fill(0xff, (Number(page) - 1) * Number(size), Number(page) * Number(size));
  writeFileSync(file, bytes);
}

it.live("sets a damaged database aside, losing no write queued in it or during a rollback", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, true)(added(["before"]));
    yield* launched(root, false)(added(["rolledBack"]));
    pageOverwritten(join(folderOf(root), "account.sqlite"), "meta");

    const recovered = yield* launched(root, true)(keptBy);
    assert.deepEqual(recovered.outbox, ["before", "rolledBack"]);
    assert.ok(readdirSync(folderOf(root)).includes("account.sqlite.damaged"));

    yield* launched(root, true)(added(["after"]));
    const back = yield* launched(root, false)(keptBy);
    assert.deepEqual(back.outbox, ["before", "rolledBack", "after"]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("sets a damaged database made before the trace columns aside, losing no queued write", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, true)(added(["before"]));
    const file = join(folderOf(root), "account.sqlite");
    const older = new DatabaseSync(file);
    older.exec("ALTER TABLE outbox DROP COLUMN trace_parent");
    older.exec("ALTER TABLE outbox DROP COLUMN baggage");
    older.exec("PRAGMA user_version = 1");
    older.close();
    pageOverwritten(file, "meta");

    assert.deepEqual((yield* launched(root, true)(keptBy)).outbox, ["before"]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

interface Named {
  readonly id: string;
  readonly name: string;
}

const NAMED = fieldKind((row: Named) => row.id);

const TRACE = { sentryTrace: "0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-1" };

const LATER_TRACE = { sentryTrace: "4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-1" };

const settled = Effect.sleep("50 millis");

it.live(
  "joined writes left by a killed app go out once at the next launch, under the first one's trace",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      const left = yield* temporaryDirectoryScoped();
      const sent: unknown[] = [];

      const rename = (
        answers: boolean,
      ): WriteDeclaration<Named, FieldChange<Named>, string, string> => ({
        kind: NAMED,
        keys: () => ["1"],
        change: (name) => () => ({ name }),
        send: (name, { key }) =>
          Effect.map(SentSendTrace, (trace) => {
            sent.push({ key, name, trace });

            return answers
              ? { answer: "renamed", txid: undefined }
              : { refused: "offline", unanswered: true as const };
          }),
        queue: {
          name: "rename",
          input: Schema.String,
          queued: () => "waits",
          holds: () => true,
          coalesced: (first, next) => `${first}, ${next}`,
        },
      });

      const opened = Effect.fnUntraced(function* (folder: string) {
        const local = yield* localCopy(yield* sqliteBackend(folder));

        const waiting = yield* local.open(ACCOUNT, {
          kept: () => [],
          moves: Stream.empty,
          restored: () => Effect.void,
        });

        const pool = yield* entityPool({
          mintKey: () => "key-1",
          replayedForMs: Number.POSITIVE_INFINITY,
          replayRefused: Effect.void,
          store: local.store,
        });

        const list = yield* pool.stand(NAMED, {
          redraw: () => Effect.void,
          confirmation: () => undefined,
          kept: ephemeral(NOT_KEPT.HOLDER),
        });

        yield* list.answer([{ id: "1", name: "Triage" }]);

        return { pool, waiting: waiting ?? [] };
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          const { pool } = yield* opened(root);

          for (const [name, trace] of [
            ["first", TRACE],
            ["second", LATER_TRACE],
          ] as const) {
            yield* Effect.forkScoped(
              pool.write(rename(false), name).pipe(Effect.provideService(SentSendTrace, trace)),
            );
            yield* settled;
          }

          cpSync(root, left, { recursive: true });
        }),
      );

      sent.splice(0);

      const relaunched = Effect.scoped(
        Effect.gen(function* () {
          const { pool, waiting } = yield* opened(left);
          yield* pool.requeue(waiting, [anyWrite(rename(true))]);
          yield* pool.resend;
          yield* settled;
        }),
      );

      yield* relaunched;
      yield* relaunched;

      assert.deepEqual(sent, [{ key: "key-1", name: "first, second", trace: TRACE }]);
    }).pipe(Effect.scoped, Effect.provide(driverOf(false, true))),
);

it.live("copies the search words at a later launch when the first could not read them", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(filled);
    const file = join(folderOf(root), "words.sqlite");
    const words = readFileSync(file);
    writeFileSync(file, "no database ".repeat(1_000));
    assert.deepEqual((yield* launched(root, true)(keptBy)).said, []);

    writeFileSync(file, words);
    assert.deepEqual((yield* launched(root, true)(keptBy)).said, FILLED.said);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.effect("opens the search words once, at the first search", () =>
  Effect.gen(function* () {
    let opens = 0;

    const kept = yield* accountCollections(
      {
        words: async () => {
          opens += 1;

          return keptWordsInMemory();
        },
        collections: async () => ({
          keep: () => assert.fail("no kind is kept here"),
          close: () => Promise.resolve(),
        }),
      },
      { kept: DEVICE_KEPT_KINDS },
      ACCOUNT,
    );

    assert.ok(kept !== undefined);
    assert.equal(opens, 0);

    yield* Effect.promise(() => kept.words.replaced([SAID]));
    const said = yield* Effect.promise(() => kept.words.threadsSaying(["ship"]));
    assert.deepEqual([...said.keys()], FILLED.said);
    assert.equal(opens, 1);
  }).pipe(Effect.scoped),
);

it.live("opens afresh over a file that is no database", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, true)(filled);
    writeFileSync(join(folderOf(root), "account.sqlite"), "no database ".repeat(1_000));

    yield* launched(root, true)(added(["k5"]));
    assert.deepEqual((yield* launched(root, true)(keptBy)).outbox, ["k5"]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);
