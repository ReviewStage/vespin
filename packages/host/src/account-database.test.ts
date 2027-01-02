import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, StatementSync } from "node:sqlite";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer, Predicate, type Scope } from "effect";
import { afterEach, vi } from "vitest";
import { accountCollections } from "./account-database.js";
import { DEVICE_KEPT_KINDS } from "./device-stored.js";
import { keptWordsInMemory } from "./kept-words.js";
import type { LocalStoreBackendSeam } from "./local-copy.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { accountDatabaseAt } from "./node/node-sqlite-driver.js";
import { earlierOutboxLaid } from "./testing/earlier-outbox.js";
import { localPlatform } from "./testing/local-store.js";

const ACCOUNT = "account-1";

afterEach(() => vi.restoreAllMocks());

const TASK_LIST = { read: "taskList", kind: "task", workspace: "w1" } as const;

const TASK = { id: "t1", name: "First" };

const SAID = { messageId: "message-1", threadId: "thread-1", words: "ship it" };

const draftOf = (task: string, draft: string) => ({ id: task, draft, base: "", current: "" });

type Opened = Effect.Success<ReturnType<LocalStoreBackendSeam["open"]>>;

const draftsOf = ({ drafts }: Opened) =>
  drafts === undefined ? Effect.die("the store keeps no drafts") : Effect.succeed(drafts);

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
  Effect.flatMap(draftsOf(opened), (drafts) =>
    Effect.forEach(keys, (key) => drafts.kept(key, JSON.stringify(draftOf(key, "Mine.")))),
  );

const draftedIn = (opened: Opened) =>
  Effect.gen(function* () {
    const restored = yield* (yield* draftsOf(opened)).restored;

    return restored.map((draft) =>
      Predicate.hasProperty(draft, "id") ? draft.id : assert.fail("a draft names no task"),
    );
  });

const keptBy = (opened: Opened) =>
  Effect.gen(function* () {
    const words = yield* wordsOf(opened);

    return {
      tasks: yield* opened.rows.loaded(TASK_LIST),
      drafts: yield* draftedIn(opened),
      said: yield* Effect.promise(async () => [...(await words.threadsSaying(["ship"])).keys()]),
    };
  });

const filled = (opened: Opened) =>
  Effect.gen(function* () {
    yield* opened.rows.answered({
      ...TASK_LIST,
      upserted: [{ key: TASK.id, row: TASK }],
      deleted: [],
      held: { every: [TASK.id] },
      cursor: { syncId: "7" },
    });

    yield* added(["k1", "k2"])(opened);
    const words = yield* wordsOf(opened);
    yield* Effect.promise(() => words.replaced([SAID]));
  });

const FILLED = {
  tasks: { rows: [TASK], cursor: { syncId: "7" } },
  drafts: ["k1", "k2"],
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

it.live("rolls back and forward again with no draft lost, or brought back once settled", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(filled);

    const swapped = (settled: string, kept: string) => (opened: Opened) =>
      Effect.gen(function* () {
        yield* (yield* draftsOf(opened)).settled(settled);
        yield* added([kept])(opened);
      });

    yield* launched(root, true)(swapped("k1", "k3"));
    const back = yield* launched(root, false)(keptBy);
    assert.deepEqual(back, { ...FILLED, drafts: ["k2", "k3"] });

    yield* launched(root, false)(swapped("k2", "k4"));
    const forward = yield* launched(root, true)(keptBy);
    assert.deepEqual(forward, { ...FILLED, drafts: ["k3", "k4"] });
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("reads the earlier drafts under one attach, and only once they were used again", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(added(["k1"]));
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    const exec = vi.spyOn(DatabaseSync.prototype, "exec");
    const all = vi.spyOn(StatementSync.prototype, "all");
    const run = vi.spyOn(StatementSync.prototype, "run");

    const opened = Effect.gen(function* () {
      for (const spy of [prepare, exec, all, run]) spy.mockClear();

      const drafts = yield* launched(root, true)(draftedIn);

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
        drafts,
        draftReads: ran.filter((sql) => sql.includes("FROM other.draft")).length,
        attaches: ran.filter((sql) => sql.startsWith("ATTACH")).length,
        cleanups: ran.filter((sql) => sql.startsWith("DELETE FROM held_read")).length,
      };
    });

    const CACHED_ATTACHES = 2;
    const skipped = { draftReads: 0, attaches: 0, cleanups: 0 };

    assert.deepEqual(yield* opened, {
      drafts: ["k1"],
      draftReads: 1,
      attaches: CACHED_ATTACHES + 1,
      cleanups: 1,
    });
    assert.deepEqual(yield* opened, { drafts: ["k1"], ...skipped });

    yield* launched(root, false)(added(["k2"]));
    const again = yield* opened;
    assert.deepEqual([again.drafts, again.draftReads, again.attaches], [["k1", "k2"], 1, 1]);
    assert.deepEqual(yield* opened, { drafts: ["k1", "k2"], ...skipped });
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("reads the earlier drafts at a later launch when the first could not", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, false)(added(["k1"]));
    const file = join(folderOf(root), "local.sqlite");
    const earlier = readFileSync(file);
    writeFileSync(file, "no database ".repeat(1_000));
    assert.deepEqual((yield* launched(root, true)(keptBy)).drafts, []);

    writeFileSync(file, earlier);
    assert.deepEqual((yield* launched(root, true)(keptBy)).drafts, ["k1"]);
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

it.live("sets a damaged database aside, losing no draft kept in it or during a rollback", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* launched(root, true)(added(["before"]));
    yield* launched(root, false)(added(["rolledBack"]));
    pageOverwritten(join(folderOf(root), "account.sqlite"), "meta");

    const recovered = yield* launched(root, true)(keptBy);
    assert.deepEqual(recovered.drafts, ["before", "rolledBack"]);
    assert.ok(readdirSync(folderOf(root)).includes("account.sqlite.damaged"));

    yield* launched(root, true)(added(["after"]));
    const back = yield* launched(root, false)(keptBy);
    assert.deepEqual(back.drafts, ["after", "before", "rolledBack"]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

const LEFT_UNSENT = [
  { name: "tasks.rename", input: { taskId: "t2", name: "Renamed" } },
  {
    name: "tasks.editDescription",
    input: { taskId: "t1", edit: { description: { base: "Invites.", value: "Invites expire." } } },
  },
];

it.live.each([
  ["account.sqlite", true, "its own file"],
  ["account.sqlite", true, "its own file, damaged"],
  ["local.sqlite", false, "the files before it"],
] as const)(
  "a description edit an earlier build left unsent becomes a draft: %j",
  ([name, accountDatabase, where]) =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      yield* launched(root, accountDatabase)(added(["k1"]));
      const file = join(folderOf(root), name);
      earlierOutboxLaid(file, LEFT_UNSENT);

      if (where.endsWith("damaged")) pageOverwritten(file, "meta");

      assert.deepEqual((yield* launched(root, true)(keptBy)).drafts, ["k1", "t1"]);
      assert.deepEqual((yield* launched(root, true)(keptBy)).drafts, ["k1", "t1"]);

      const database = new DatabaseSync(join(folderOf(root), "account.sqlite"));
      const left = database.prepare("SELECT name FROM sqlite_master WHERE name = 'outbox'").all();
      database.close();
      assert.deepEqual(left, []);
    }).pipe(Effect.scoped, Effect.provide(localPlatform)),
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
    assert.deepEqual((yield* launched(root, true)(keptBy)).drafts, ["k5"]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);
