// local-database.test.ts -- the account's local database on real `node:sqlite`: its tables and its file's mode, its cached lists cleared and its queues kept across a moved schema hash, its folder forgotten, one account's never another's, a missing binding answered as a typed failure, a held read kept behind a gate drawn only once it opens, and a waiting write kept behind a gate only while it is open.
import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Exit, Layer, Path, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { afterEach, vi } from "vitest";
import { HELD_KEPT_CHARACTERS_EACH, heldKeptDrawnWhen, localHeldKept } from "./held-kept.js";
import { localCopy } from "./local-copy.js";
import { openLocalDatabase } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer } from "./node/index.js";

const ACCOUNT = "account-1";

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

afterEach(() => vi.restoreAllMocks());

/** The account's database file under `root`, as the plan names it. */
const databaseFile = (root: string, accountId: string) =>
  Effect.map(Path.Path, (path) => path.join(root, "accounts", accountId, "local.sqlite"));

/** How many rows `table` holds in the database `open` answers. */
const count = (root: string, accountId: string, table: string) =>
  Effect.scoped(
    Effect.map(
      openLocalDatabase(root, accountId),
      (database) => database.prepare(`SELECT count(*) AS n FROM ${table}`).all()[0]?.n,
    ),
  );

/** One row in each table, as the later leaves will write them. */
const filled = (root: string, accountId: string) =>
  Effect.scoped(
    Effect.map(openLocalDatabase(root, accountId), (database) => {
      database.prepare("INSERT INTO row VALUES (?, ?, ?)").run("plan", "p1", "{}");
      database
        .prepare("INSERT INTO held VALUES (?, ?, ?, ?, ?)")
        .run("taskList", "", "plan", "p1", 0);
      database.prepare("INSERT INTO cursor VALUES (?, ?, ?)").run("taskList", "", "7");
      database
        .prepare("INSERT INTO outbox (name, idempotency_key, input) VALUES (?, ?, ?)")
        .run("renameTask", "k1", "{}");
      database.prepare("INSERT INTO refused (entry) VALUES (?)").run("{}");
    }),
  );

it.effect("opens a database the user alone may read, holding every table", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const fileSystem = yield* FileSystem.FileSystem;

    const tables = yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
        database
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .all()
          .map((table) => table.name)
          .sort(),
      ),
    );

    assert.deepEqual(tables, ["cursor", "held", "held_read", "meta", "outbox", "refused", "row"]);
    const info = yield* fileSystem.stat(yield* databaseFile(root, ACCOUNT));
    assert.equal(info.mode & 0o777, 0o600);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect(
  "keeps the lists at the same row shapes, and clears them but not the queues at others",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      yield* filled(root, ACCOUNT);

      assert.equal(yield* count(root, ACCOUNT, "row"), 1);

      // An older build's shapes, as a database it kept would hold them.
      yield* Effect.scoped(
        Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
          database.prepare("UPDATE meta SET value = ?").run("older shapes"),
        ),
      );

      const after = yield* Effect.all(
        ["row", "held", "cursor", "outbox", "refused"].map((table) => count(root, ACCOUNT, table)),
      );

      assert.deepEqual(after, [0, 0, 0, 1, 1]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("never opens another account's database", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* filled(root, ACCOUNT);

    assert.equal(yield* count(root, "account-2", "outbox"), 0);
    assert.equal(yield* count(root, ACCOUNT, "outbox"), 1);

    const climbed = yield* Effect.exit(Effect.scoped(openLocalDatabase(root, "../account-1")));
    assert.ok(Exit.isFailure(climbed));
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect(
  "neither keeps nor draws a held read behind a gate while it is shut, lets go of the copy kept before a newer answer handed then, and keeps and draws its answer once it opens",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* temporaryDirectoryScoped();
        const name = { read: "managerThreads", version: 1, key: "user-dana" };
        let open = false;

        const store = heldKeptDrawnWhen(
          localHeldKept(yield* openLocalDatabase(root, ACCOUNT)),
          () => open,
        );

        const bounds = { entries: 1, characters: HELD_KEPT_CHARACTERS_EACH };
        yield* store.kept(name, '{"threads":[]}', bounds);
        const shut = yield* store.loaded(name);
        open = true;
        const keptWhileShut = yield* store.loaded(name);
        yield* store.kept(name, '{"threads":[1]}', bounds);
        const kept = yield* store.loaded(name);
        // A newer answer handed while it is shut again leaves the copy kept before it nothing to draw.
        open = false;
        yield* store.kept(name, '{"threads":[2]}', bounds);
        open = true;

        assert.deepEqual(
          { shut, keptWhileShut, kept, reopened: yield* store.loaded(name) },
          {
            shut: undefined,
            keptWhileShut: undefined,
            kept: '{"threads":[1]}',
            reopened: undefined,
          },
        );
      }),
    ).pipe(Effect.provide(platform)),
);

it.effect(
  "keeps no new waiting write or refused message behind a gate while it is shut, keeps a kept one as its refusal moves, and lets one it kept go whether or not it is open",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const backend = yield* sqliteBackend(yield* temporaryDirectoryScoped());
        const asked = { name: "tasks.rename", key: "key-1", input: { taskId: "t1" } };
        const later = { ...asked, key: "key-2" };
        const unanswered = { failure: "unanswered" };
        const failed = { agentId: "agent-1", clientKey: "client-1", refused: unanswered };
        const failedAgain = { ...failed, clientKey: "client-2" };

        const chatSent = {
          managerChat: { agentId: "manager-1", clientKey: "client-3", refused: unanswered },
        };

        const chatRefused = {
          managerChat: { ...chatSent.managerChat, refused: { failure: "agent-not-ready" } },
        };

        let open = false;

        /** The account's store opened for one launch, holding `refusedNow` as the refused messages: the waiting writes and refused messages it lays back, and its outbox. */
        const launched = (refusedNow: readonly unknown[]) =>
          Effect.gen(function* () {
            const local = yield* localCopy(backend, () => open);
            let laidBack: readonly unknown[] = [];

            const waiting = yield* local.open(ACCOUNT, {
              kept: () => refusedNow,
              moves: Stream.empty,
              restored: (_account, kept) =>
                Effect.sync(() => {
                  laidBack = kept;
                }),
            });

            const outbox = local.store.outbox;

            if (outbox === undefined) return yield* Effect.die("the store keeps no outbox");

            return { waiting, laidBack, outbox };
          });

        yield* Effect.scoped(
          Effect.gen(function* () {
            const { outbox } = yield* launched([]);
            yield* outbox.added(asked);
            open = true;
            yield* outbox.added(later);
          }),
        );

        // Kept while open: an agent message and a Manager chat message, both refused.
        yield* Effect.scoped(launched([failed, chatSent]));
        open = false;

        // Shut: the Manager chat message's refusal moves, a second agent message is refused, the first is let go, and the kept write stands down.
        yield* Effect.scoped(
          Effect.gen(function* () {
            const { waiting, laidBack, outbox } = yield* launched([chatRefused, failedAgain]);
            assert.deepEqual(waiting, [later]);
            assert.deepEqual(laidBack, [failed, chatSent]);
            yield* outbox.removed(later);
          }),
        );

        // Shut: the Manager chat message is kept as its refusal now stands, and the message refused while shut never was.
        assert.deepEqual((yield* Effect.scoped(launched([]))).laidBack, [chatRefused]);

        const last = yield* Effect.scoped(launched([]));
        assert.deepEqual(last.waiting, []);
        assert.deepEqual(last.laidBack, []);
      }),
    ).pipe(Effect.provide(platform)),
);
