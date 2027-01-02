import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { INBOX_KEPT_READ } from "@repo/host/device-stored";
import { INBOX_THREAD } from "@repo/host/inbox-collections";
import { INBOX_MESSAGE, type ThreadMessage } from "@repo/host/inbox-messages";
import {
  INBOX_REACH,
  inboxRowAttends,
  inboxRowsSource,
  inboxRowsWhere,
  type PlacedInboxRow,
} from "@repo/host/inbox-rows";
import { heardWords, messageSaid } from "@repo/host/kept-words";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { entityPool, ephemeral, NOT_KEPT, ROWS_IN_COLLECTION } from "@repo/sync";
import { createLiveQueryCollection } from "@tanstack/react-db";
import { Effect, Layer, type Scope } from "effect";
import { describe, expect, vi } from "vitest";
import type { OpenDatabaseAsync } from "./expo-connections.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";

const ACCOUNT = "account-1";

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const temporary = temporaryDirectoryScoped();

const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

function thread(index: number, fields: Partial<PlacedInboxRow> = {}): PlacedInboxRow {
  return {
    ...inboxRowOf({
      id: uuid(index),
      agentId: "agent",
      key: `thread-${index}`,
      revision: 1,
      version: 1,
      title: `Thread ${index}`,
      needsReply: false,
      status: INBOX_STATUS.CLOSED,
      postedAt: 1,
      updatedAt: index + 1,
    }),
    taskId: null,
    ...fields,
  };
}

const message = (index: number, threadIndex: number, text: string): ThreadMessage => ({
  id: uuid(10_000 + index),
  threadId: uuid(threadIndex),
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text,
  createdAt: index + 1,
});

const THREADS = [
  ...Array.from({ length: 300 }, (_, index) => thread(index)),
  thread(300, { status: INBOX_STATUS.OPEN }),
  thread(301, { unread: true }),
  thread(302, { unread: false }),
  thread(303, { remindAt: 0 }),
];

const SAID = ["Ship the Build", "ci is red", '100% "done"', "Déployer 日本語 now", "nothing here"];

const MESSAGES = Array.from({ length: 1_100 }, (_, index) =>
  message(index, index % 300, `${SAID[index % SAID.length]} ${index}`),
);

const SEARCHES = [
  ["build"],
  ["build", "ship"],
  ["ci"],
  ["ci", "red"],
  ['"done"'],
  ["日本語"],
  ["déployer"],
  ["100%"],
  ["absent"],
];

const ids = (rows: readonly { readonly id: string }[]) => rows.map(({ id }) => id).toSorted();

interface Build {
  readonly oneFile: boolean;
  readonly inTables?: boolean;
  readonly openAsync?: OpenDatabaseAsync;
  readonly account?: string;
}

const opened = Effect.fnUntraced(function* (
  root: string,
  { oneFile, inTables = true, openAsync = nodeOpenDatabaseAsync, account = ACCOUNT }: Build,
) {
  const driver = expoSqliteDriver(nodeOpenDatabase, openAsync, undefined, () =>
    Promise.resolve(oneFile),
  );

  const { account: accountDriver } = driver;

  if (accountDriver === undefined) return yield* Effect.die("the phone keeps no account file");

  const backend = yield* sqliteBackend(root).pipe(
    Effect.provideService(LocalDatabaseDriver, {
      ...driver,
      account: {
        ...accountDriver,
        open: async (file) => {
          const database = await accountDriver.open(file);

          return inTables ? database : { ...database, tables: undefined };
        },
      },
    }),
  );

  const kept = yield* Effect.flatMap(backend.open(account), ({ collections }) => collections);

  if (kept === undefined) return yield* Effect.die("the phone keeps no collections");
  const scope = yield* Effect.scope;
  const collections = { keep: kept.keep, rowsNow: kept.rowsNow, scope, heldRows: kept.heldRows };

  const pool = yield* entityPool({
    mintKey: () => "key",
    replayedForMs: Number.POSITIVE_INFINITY,
    replayRefused: Effect.void,
    store: { collections: () => collections },
  });

  const threads = yield* pool.stand(INBOX_THREAD, {
    redraw: () => Effect.void,
    confirmation: () => undefined,
    kept: { name: INBOX_KEPT_READ, kind: "inboxThread", row: ROWS_IN_COLLECTION },
    owns: true,
  });

  const messages = yield* pool.stand(INBOX_MESSAGE, {
    redraw: () => Effect.void,
    confirmation: () => undefined,
    kept: ephemeral(NOT_KEPT.KIND),
    owns: true,
  });

  const words = heardWords(() => kept.words);
  kept.words.movedWithRows?.(words.moved);
  const source = inboxRowsSource(pool, words, () => kept.inboxThreads);

  const laid = Effect.fnUntraced(function* (
    rows: readonly PlacedInboxRow[],
    said: readonly ThreadMessage[],
    cursor: { readonly at: string },
  ) {
    yield* Effect.promise(() =>
      words.replaced(
        said.map((each) => ({
          messageId: each.id,
          threadId: each.threadId,
          words: messageSaid(each),
        })),
      ),
    );
    yield* messages.answer(said);
    yield* threads.answer(rows, { cursor });
    yield* messages.accepted;
    yield* threads.accepted;
  });

  const wholeRead = (each?: (published: readonly PlacedInboxRow[]) => void) =>
    Effect.promise(
      () =>
        new Promise<readonly (readonly PlacedInboxRow[])[]>((resolve) => {
          const whole = source.whole();
          const published: (readonly PlacedInboxRow[])[] = [];

          whole?.watch(() => {
            const read = whole.read();

            if (read === undefined) return;
            published.push(read.rows);
            each?.(read.rows);

            if (read.whole) resolve([...published]);
          });
        }),
    );

  const searched = Effect.promise(() =>
    Promise.all(
      SEARCHES.map(async (tokens) =>
        [...(await words.threadsSaying(tokens))]
          .map(([id, said]) => `${id} ${said.join()}`)
          .toSorted(),
      ),
    ),
  );

  return { pool, threads, messages, words, source, laid, wholeRead, searched };
});

const launched = <A, Failure>(
  root: string,
  build: Build,
  step: (
    launch: Effect.Success<ReturnType<typeof opened>>,
  ) => Effect.Effect<A, Failure, Scope.Scope>,
) => Effect.scoped(Effect.flatMap(opened(root, build), step));

const tableRows = (root: string, sql: string, file = "account.sqlite") => {
  const database = new DatabaseSync(join(root, "accounts", ACCOUNT, file), { readOnly: true });
  const rows = database.prepare(sql).all();
  database.close();

  return rows;
};

const cursorsIn = (root: string) =>
  tableRows(root, "SELECT read, table_name, cursor FROM sync_cursors");

const CURSOR = { at: "10" };

const CURSOR_KEPT = [
  { read: INBOX_KEPT_READ, table_name: "inbox_threads", cursor: JSON.stringify(CURSOR) },
];

function failingOn(statement: string): OpenDatabaseAsync {
  return async (name, options, directory) => {
    const database = await nodeOpenDatabaseAsync(name, options, directory);

    return {
      ...database,
      runAsync: async (source, params) => {
        if (source.startsWith(statement)) throw new Error("the disk refused");

        return database.runAsync(source, params);
      },
    };
  };
}

const MODES = [
  { mode: "collections.sqlite beside the account file", oneFile: false },
  { mode: "one account file", oneFile: true },
];

describe.each(MODES)("the Inbox on a phone with $mode", ({ oneFile }) => {
  const collectionsFile = oneFile ? "account.sqlite" : "collections.sqlite";

  const legacyRows = (root: string) =>
    tableRows(
      root,
      `SELECT registry.table_name AS name FROM cache_generation AS generation
JOIN collection_registry AS registry ON registry.collection_id = generation.physical_id
WHERE generation.logical_id IN ('inboxThread', 'inboxMessage') ORDER BY name`,
      collectionsFile,
    ).map(({ name }) => tableRows(root, `SELECT * FROM "${String(name)}"`, collectionsFile));

  const legacyWords = (root: string) =>
    tableRows(
      root,
      "SELECT * FROM message_words ORDER BY message_id",
      oneFile ? "account.sqlite" : "words.sqlite",
    );

  const before = (root: string) =>
    launched(root, { oneFile, inTables: false }, ({ laid, searched }) =>
      Effect.andThen(laid(THREADS, MESSAGES, CURSOR), searched),
    );

  it.live("an upgrade offline draws and searches what it kept, and leaves the old files be", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      const found = yield* before(root);
      const left = [legacyRows(root), legacyWords(root)];
      expect(
        legacyRows(root)
          .map((rows) => rows.length)
          .toSorted(),
      ).toEqual([1_100, 304]);

      const upgraded = yield* launched(root, { oneFile }, ({ pool, wholeRead, searched }) =>
        Effect.gen(function* () {
          const published = yield* wholeRead();

          return { published, found: yield* searched, oldest: pool.row(INBOX_THREAD, uuid(0)) };
        }),
      );

      expect(ids(upgraded.published[0] ?? [])).toEqual(ids(THREADS.slice(-40)));
      expect(ids(upgraded.published.at(-1) ?? [])).toEqual(ids(THREADS));
      expect(upgraded.oldest).toEqual(THREADS[0]);
      expect(found.map((threads) => threads.length > 0)).toEqual(
        SEARCHES.map(([token]) => token !== "absent"),
      );
      expect(upgraded.found).toEqual(found);
      expect(cursorsIn(root)).toEqual(CURSOR_KEPT);
      expect([legacyRows(root), legacyWords(root)]).toEqual(left);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("an Inbox an older build emptied is carried over again, as that build left it", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* before(root);
      yield* launched(root, { oneFile }, ({ wholeRead }) => wholeRead());

      const later = [...THREADS.slice(1), thread(500)];
      yield* launched(root, { oneFile, inTables: false }, ({ laid }) =>
        laid(later, MESSAGES, { at: "20" }),
      );
      const database = new DatabaseSync(join(root, "accounts", ACCOUNT, "account.sqlite"));
      database.exec(`DELETE FROM inbox_threads; DELETE FROM inbox_messages; DELETE FROM sync_cursors;
UPDATE meta SET value = '2' WHERE key = 'schema_version:inbox_threads';
UPDATE meta SET value = '1' WHERE key = 'schema_version:inbox_messages';`);
      database.close();

      const published = yield* launched(root, { oneFile }, ({ wholeRead }) => wholeRead());

      expect(ids(published.at(-1) ?? [])).toEqual(ids(later));
      expect(tableRows(root, "SELECT COUNT(*) AS kept FROM inbox_messages")).toEqual([
        { kept: MESSAGES.length },
      ]);
      expect(cursorsIn(root).map(({ cursor }) => cursor)).toEqual([JSON.stringify({ at: "20" })]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("an Inbox kept without its messages is drawn offline, and asked for again whole", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile, inTables: false }, ({ laid }) => laid(THREADS, [], CURSOR));
      const published = yield* launched(root, { oneFile }, ({ wholeRead }) => wholeRead());

      expect(ids(published.at(-1) ?? [])).toEqual(ids(THREADS));
      expect(cursorsIn(root)).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("an Inbox that cannot be carried over keeps no cursor, and its next answer is kept", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* before(root);
      const openAsync = failingOn("INSERT INTO main.inbox_messages");

      const failed = yield* launched(root, { oneFile, openAsync }, ({ wholeRead }) =>
        Effect.sync(() => [tableRows(root, "SELECT id FROM inbox_threads"), cursorsIn(root)]).pipe(
          Effect.zip(wholeRead()),
        ),
      );

      expect(failed).toEqual([[[], []], [[]]]);

      yield* launched(root, { oneFile }, ({ laid }) => laid(THREADS, MESSAGES, CURSOR));
      expect(cursorsIn(root)).toEqual(CURSOR_KEPT);
      expect(
        ids((yield* launched(root, { oneFile }, ({ wholeRead }) => wholeRead())).at(-1) ?? []),
      ).toEqual(ids(THREADS));
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("another account reads none of it and changes none of it", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile }, ({ laid }) => laid(THREADS, MESSAGES, CURSOR));

      const mine = () =>
        ["inbox_threads", "inbox_messages", "sync_cursors"].map((table) =>
          tableRows(root, `SELECT * FROM ${table}`),
        );

      const kept = mine();

      const theirs = yield* launched(root, { oneFile, account: "account-2" }, (launch) =>
        Effect.gen(function* () {
          const read = [yield* launch.wholeRead(), yield* launch.searched];
          yield* launch.laid([thread(0, { title: "theirs" })], [], { at: "20" });

          return read;
        }),
      );

      expect(theirs).toEqual([[[]], SEARCHES.map(() => [])]);
      expect(mine()).toEqual(kept);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );
});

it.live("attention reads the threads that attend, and the opened thread beside them", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    yield* launched(root, { oneFile: false }, ({ laid }) => laid(THREADS, [], CURSOR));
    const attending = THREADS.filter(inboxRowAttends);
    expect(attending.length).toBe(3);

    yield* launched(root, { oneFile: false }, ({ pool }) =>
      Effect.gen(function* () {
        const collection = yield* pool.collection(INBOX_THREAD);

        for (const [opened, expected] of [
          [undefined, attending],
          [uuid(7), [...attending, THREADS[7]]],
        ] as const) {
          const query = createLiveQueryCollection((q) =>
            q.from({ item: collection }).where(({ item }) =>
              inboxRowsWhere(item, {
                kind: INBOX_REACH.ATTENTION,
                ...(opened === undefined ? undefined : { thread: opened }),
              }),
            ),
          );

          yield* Effect.promise(() => query.preload());
          expect(ids(query.toArray)).toEqual(ids(expected.flatMap((row) => row ?? [])));
          yield* Effect.promise(() => query.cleanup());
        }

        expect(collection.size).toBe(4);
      }),
    );

    expect(
      tableRows(root, "SELECT COUNT(*) AS counted FROM inbox_threads WHERE needs_attention = 1"),
    ).toEqual([{ counted: attending.length }]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live(
  "a thread that moves or goes while older pages read shows at once and ends listed once",
  () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile: false }, ({ laid }) => laid(THREADS, [], CURSOR));
      const moved = thread(5, { updatedAt: 9_000, title: "moved" });
      const edited = thread(299, { updatedAt: 9_001, title: "edited" });

      const last = yield* launched(root, { oneFile: false }, ({ threads, wholeRead }) =>
        Effect.gen(function* () {
          let changed = false;

          const published = yield* wholeRead(() => {
            if (changed) return;
            changed = true;
            Effect.runFork(
              threads.answer([moved, edited], { gone: [uuid(6)], cursor: { at: "11" } }),
            );
          });

          return published.at(-1) ?? [];
        }),
      );

      expect(ids(last)).toEqual(ids(THREADS.filter(({ id }) => id !== uuid(6))));
      expect(last.find(({ id }) => id === moved.id)).toEqual(moved);
      expect(last.find(({ id }) => id === edited.id)).toEqual(edited);
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("an Inbox whose page fails still follows changes, and reads on when next opened", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    yield* launched(root, { oneFile: false }, ({ laid }) => laid(THREADS, [], CURSOR));
    const failed = vi.spyOn(console, "error").mockImplementation(() => undefined);
    yield* Effect.addFinalizer(() => Effect.sync(() => failed.mockRestore()));
    let refuses = true;

    const openAsync: OpenDatabaseAsync = async (name, options, directory) => {
      const database = await nodeOpenDatabaseAsync(name, options, directory);

      return {
        ...database,
        getAllAsync: async (source, params) => {
          if (refuses && source.includes("(updated_at, id) <")) throw new Error("the disk refused");

          return database.getAllAsync(source, params);
        },
      };
    };

    yield* launched(root, { oneFile: false, openAsync }, ({ source, threads }) =>
      Effect.gen(function* () {
        const whole = source.whole();
        whole?.watch(() => undefined);
        yield* Effect.promise(() => vi.waitFor(() => expect(failed).toHaveBeenCalledOnce()));

        const posted = thread(400);
        yield* threads.answer([posted], { gone: [], cursor: { at: "11" } });
        expect(whole?.read()?.whole).toBe(false);
        expect(ids(whole?.read()?.rows ?? [])).toEqual(ids([...THREADS.slice(-40), posted]));

        refuses = false;
        whole?.watch(() => undefined);
        yield* Effect.promise(() => vi.waitFor(() => expect(whole?.read()?.whole).toBe(true)));
        expect(ids(whole?.read()?.rows ?? [])).toEqual(ids([...THREADS, posted]));
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("a close while older pages read never publishes a short Inbox as whole", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    yield* launched(root, { oneFile: false }, ({ laid }) => laid(THREADS, [], CURSOR));
    const wholes: number[] = [];

    yield* launched(root, { oneFile: false }, ({ source }) =>
      Effect.sync(() => {
        const whole = source.whole();

        whole?.watch(() => {
          const read = whole.read();

          if (read?.whole === true) wholes.push(read.rows.length);
        });
      }),
    );
    yield* Effect.sleep(50);

    expect(wholes.filter((length) => length < THREADS.length)).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("search tells of a message once it is kept, and finds it, its edit, and not its past", () =>
  Effect.gen(function* () {
    const root = yield* temporary;

    yield* launched(root, { oneFile: false }, ({ laid, messages, words }) =>
      Effect.gen(function* () {
        yield* laid(THREADS, [message(0, 1, "first draft")], CURSOR);
        const heard: Promise<number>[] = [];
        words.heard(() => heard.push(words.threadsSaying(["final"]).then(({ size }) => size)));

        yield* messages.answer([message(0, 1, "final copy")], { gone: [] });
        yield* messages.accepted;
        expect(yield* Effect.promise(() => Promise.all(heard))).toEqual([1]);
        expect((yield* Effect.promise(() => words.threadsSaying(["draft"]))).size).toBe(0);

        yield* messages.answer([], { gone: [uuid(10_000)] });
        yield* messages.accepted;
        expect((yield* Effect.promise(() => words.threadsSaying(["final"]))).size).toBe(0);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const isSlow = (step: string) =>
  (step.includes("SCAN") &&
    !step.startsWith("SCAN json_each ") &&
    !step.startsWith("SCAN inbox_messages_fts VIRTUAL TABLE INDEX")) ||
  step.includes("USE TEMP B-TREE");

it.live("only a whole table's read and a short word's search scan, and none sorts", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    const statements = new Set<string>();

    const openAsync: OpenDatabaseAsync = async (name, options, directory) => {
      const database = await nodeOpenDatabaseAsync(name, options, directory);

      return {
        ...database,
        runAsync: (source, params) => {
          statements.add(source);

          return database.runAsync(source, params);
        },
        getAllAsync: (source, params) => {
          statements.add(source);

          return database.getAllAsync(source, params);
        },
      };
    };

    yield* launched(root, { oneFile: false, openAsync }, (launch) =>
      Effect.gen(function* () {
        yield* launch.laid(THREADS, MESSAGES, CURSOR);
        statements.clear();
        yield* launch.messages.answer([message(0, 1, "edited")], { gone: [uuid(10_001)] });
        yield* launch.messages.accepted;
        yield* launch.wholeRead();
        yield* launch.searched;
        const threads = yield* launch.pool.collection(INBOX_THREAD);

        for (const reach of [
          { kind: INBOX_REACH.ATTENTION },
          { kind: INBOX_REACH.ATTENTION, thread: uuid(7) },
          { kind: INBOX_REACH.AGENT, agentId: "agent" },
          { kind: INBOX_REACH.THREAD, thread: uuid(7) },
        ] as const) {
          const query = createLiveQueryCollection((q) =>
            q.from({ item: threads }).where(({ item }) => inboxRowsWhere(item, reach)),
          );

          yield* Effect.promise(() => query.preload());
          yield* Effect.promise(() => query.cleanup());
        }
      }),
    );

    const slow = [...statements]
      .filter((sql) => /\binbox_(?:threads|messages)\b/u.test(sql))
      .filter((sql) =>
        tableRows(root, `EXPLAIN QUERY PLAN ${sql}`).some(({ detail }) => isSlow(String(detail))),
      );

    expect(statements.size).toBeGreaterThan(8);
    expect(slow.filter((sql) => !sql.includes("GROUP BY thread_id"))).toEqual([]);
    expect(slow.length).toBe(2);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
