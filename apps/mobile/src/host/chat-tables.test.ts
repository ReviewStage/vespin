import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { MESSAGES_READ, type MessageRow, THREAD_KEY } from "@repo/features/messages-live";
import { CHAT_KEPT_READ, DEVICE_STORED } from "@repo/host/device-stored";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import { type MessagesAnswer, type MessagesSeal, messagesPool } from "@repo/host/messages-pool";
import { POOL_INDEX, UNSEQUENCED } from "@repo/host/pool-rows";
import { messageRow } from "@repo/host/testing/message-row";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  type EntityPool,
  entityPool,
  ROWS_IN_COLLECTION,
  type RowKind,
  type StoredKind,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/react-db";
import { Effect, Layer, Queue, Schema, type Scope } from "effect";
import { describe, expect } from "vitest";
import type { OpenDatabaseAsync } from "./expo-connections.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";

const ACCOUNT = "account-1";

const AGENT = "manager-a";

const CHAT = { kind: THREAD_KEY.CHAT, agentId: AGENT } as const;

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const temporary = temporaryDirectoryScoped();

const fileIn = (root: string, name: string) => join(root, "accounts", ACCOUNT, name);

interface Build {
  readonly oneFile: boolean;
  readonly keepsChatInTables?: boolean;
  readonly openAsync?: OpenDatabaseAsync;
  readonly account?: string;
}

const encodeMessages = Schema.encodeSync(Schema.Array(MESSAGES_READ.parts.messages.row));

function answerOf(rows: readonly MessageRow[], next: string): MessagesAnswer {
  const query = (answered: readonly unknown[]): SealedLiveQueryWire => ({
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    digest: next,
    rows: answered,
    sync: { next },
  });

  return {
    url: LIVE_POLL_URL,
    queries: {
      messages: query(encodeMessages(rows)),
      files: query([]),
      asks: query([]),
      replies: query([]),
    },
  };
}

const opened = Effect.fnUntraced(function* (
  root: string,
  { oneFile, keepsChatInTables = true, openAsync = nodeOpenDatabaseAsync, account }: Build,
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

          return keepsChatInTables ? database : { ...database, tables: undefined };
        },
      },
    }),
  );

  const kept = yield* Effect.flatMap(
    backend.open(account ?? ACCOUNT),
    ({ collections }) => collections,
  );

  if (kept === undefined) return yield* Effect.die("the phone keeps no collections");
  const scope = yield* Effect.scope;
  const collections = { keep: kept.keep, rowsNow: kept.rowsNow, scope, heldRows: kept.heldRows };

  const pool = yield* entityPool({
    mintKey: () => "key",
    replayedForMs: Number.POSITIVE_INFINITY,
    replayRefused: Effect.void,
    store: { collections: () => collections },
  });

  const line = Effect.all({
    asked: Queue.unbounded<MessagesSeal>(),
    answers: Queue.unbounded<MessagesAnswer>(),
  });

  const follows = yield* line;
  const pages = yield* line;

  const messages = yield* messagesPool({
    pool,
    seal: (seal) => {
      const { asked, answers } = seal.before === undefined ? follows : pages;

      return Effect.andThen(Queue.offer(asked, seal), Queue.take(answers));
    },
  });

  const lay = (rows: readonly MessageRow[]) =>
    messages.lay({ messages: rows, files: [], goneMessages: [], goneFiles: [], at: undefined });

  const answeredOn =
    ({ asked, answers }: typeof follows) =>
    (rows: readonly MessageRow[], next: string) =>
      Effect.tap(Queue.take(asked), () => Queue.offer(answers, answerOf(rows, next)));

  const drawing = Effect.fnUntraced(function* (
    index: typeof POOL_INDEX.CHAT | typeof POOL_INDEX.ITEM,
    value: string,
  ) {
    const drawn = yield* Queue.unbounded<readonly string[]>();

    yield* Effect.forkScoped(
      messages.drawn(index, value, (rows) =>
        Queue.offerUnsafe(
          drawn,
          rows.map(({ id }) => id),
        ),
      ),
    );

    return drawn;
  });

  return { pool, messages, lay, answered: answeredOn(follows), paged: answeredOn(pages), drawing };
});

const launched = <A, Failure>(
  root: string,
  build: Build,
  step: (
    launch: Effect.Success<ReturnType<typeof opened>>,
  ) => Effect.Effect<A, Failure, Scope.Scope>,
) => Effect.scoped(Effect.flatMap(opened(root, build), step));

const until = <A>(drawn: Queue.Queue<A>, settled: (value: A) => boolean): Effect.Effect<A> =>
  Effect.flatMap(Queue.take(drawn), (value) =>
    settled(value) ? Effect.succeed(value) : until(drawn, settled),
  );

const followed = (
  launch: Effect.Success<ReturnType<typeof opened>>,
  rows: readonly MessageRow[],
  next: string,
) =>
  Effect.gen(function* () {
    const drawn = yield* launch.drawing(POOL_INDEX.CHAT, AGENT);
    const { sync } = yield* launch.answered(rows, next);
    const ids = yield* until(drawn, (shown) => rows.every(({ id }) => shown.includes(id)));

    return { sync, ids };
  });

const tableRows = (root: string, sql: string, file = "account.sqlite") => {
  const database = new DatabaseSync(fileIn(root, file), { readOnly: true });
  const rows = database.prepare(sql).all();
  database.close();

  return rows;
};

const keptIds = (root: string) =>
  tableRows(root, "SELECT id FROM messages ORDER BY seq, id").map(({ id }) => id);

const OLD = [messageRow("one", 1), messageRow("two", 2)];

function keyedBy<Row extends { readonly id: string }>(stored: StoredKind): RowKind<Row, never> {
  return { key: (row) => row.id, stored, drawn: () => undefined };
}

const laidIn = <Row extends { readonly id: string }>(
  pool: EntityPool,
  kind: RowKind<Row, never>,
  name: string,
  rows: readonly Row[],
  cursor?: { readonly at: string },
) =>
  Effect.gen(function* () {
    const held = yield* pool.stand(kind, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: { name, kind: kind.stored?.name ?? name, row: ROWS_IN_COLLECTION },
      owns: true,
    });

    yield* held.answer(rows, { gone: [], cursor });
    yield* held.accepted;
  });

const readIn = <Row extends { readonly id: string }>(pool: EntityPool, kind: RowKind<Row, never>) =>
  Effect.gen(function* () {
    const collection = yield* pool.collection(kind);
    const query = createLiveQueryCollection((q) => q.from({ row: collection }));
    yield* Effect.promise(() => query.preload());
    const rows = query.toArray.length;
    yield* Effect.promise(() => query.cleanup());

    return rows;
  });

const PLACED = { agentId: AGENT, call: "own", seq: 1, latestSeq: 1 };

const OTHER_KINDS = [
  { table: "turns", stored: DEVICE_STORED.TURN, read: CHAT_KEPT_READ.TURNS },
  {
    table: "transcript_heads",
    stored: DEVICE_STORED.TRANSCRIPT_HEAD,
    read: CHAT_KEPT_READ.TRANSCRIPT_HEADS,
  },
  {
    table: "manager_threads",
    stored: DEVICE_STORED.MANAGER_THREAD,
    read: CHAT_KEPT_READ.MANAGER_THREADS,
  },
];

const MODES = [
  { mode: "collections.sqlite beside the account file", oneFile: false },
  { mode: "one account file", oneFile: true },
];

describe.each(MODES)("chat on a phone with $mode", ({ oneFile }) => {
  const collectionsFile = oneFile ? "account.sqlite" : "collections.sqlite";

  const legacyMessages = (root: string) => {
    const [generations] = tableRows(
      root,
      "SELECT 1 FROM sqlite_master WHERE name = 'cache_generation'",
      collectionsFile,
    );

    if (generations === undefined) return undefined;

    const [collection] = tableRows(
      root,
      `SELECT registry.table_name AS name FROM cache_generation AS generation
JOIN collection_registry AS registry ON registry.collection_id = generation.physical_id
WHERE generation.logical_id = 'message'`,
      collectionsFile,
    );

    return collection === undefined
      ? undefined
      : tableRows(root, `SELECT * FROM "${String(collection.name)}"`, collectionsFile);
  };

  it.live("an upgrade draws the messages it kept, asks from their cursor, and leaves them be", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile, keepsChatInTables: false }, (launch) =>
        followed(launch, OLD, "10"),
      );
      const before = legacyMessages(root);
      expect(before?.length).toBe(2);

      const upgraded = yield* launched(root, { oneFile }, (launch) =>
        Effect.gen(function* () {
          const drawn = yield* launch.drawing(POOL_INDEX.CHAT, AGENT);
          const offline = yield* until(drawn, (ids) => ids.length > 0);

          return { offline, ...(yield* followed(launch, [...OLD, messageRow("three", 3)], "11")) };
        }),
      );

      expect(upgraded).toEqual({
        offline: ["two", "one"],
        sync: "10",
        ids: ["three", "two", "one"],
      });
      expect(keptIds(root)).toEqual(["one", "two", "three"]);
      expect(legacyMessages(root)).toEqual(before);
      expect(existsSync(fileIn(root, "collections.sqlite"))).toBe(!oneFile);

      expect(
        yield* launched(root, { oneFile }, (launch) =>
          followed(launch, [...OLD, messageRow("three", 3)], "12"),
        ),
      ).toEqual({ sync: "11", ids: ["three", "two", "one"] });
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("a fresh install keeps no chat row in its collections", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile }, (launch) => followed(launch, OLD, "10"));

      expect(keptIds(root)).toEqual(["one", "two"]);
      expect(legacyMessages(root)).toBeUndefined();
      expect(
        tableRows(root, "SELECT value FROM meta WHERE key = 'schema_version:messages'"),
      ).toEqual([{ value: expect.stringMatching(`\\.${DEVICE_STORED.MESSAGE.version}$`) }]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("messages that cannot be carried over are asked for again and kept", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile, keepsChatInTables: false }, (launch) =>
        followed(launch, OLD, "10"),
      );

      const openAsync = failingOn("INSERT INTO main.messages");

      expect(
        yield* launched(root, { oneFile, openAsync }, (launch) => followed(launch, OLD, "11")),
      ).toEqual({ sync: "", ids: ["two", "one"] });
      expect(yield* launched(root, { oneFile }, (launch) => followed(launch, OLD, "12"))).toEqual({
        sync: "11",
        ids: ["two", "one"],
      });
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("another account reads none of it and changes none of it", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile }, (launch) => followed(launch, OLD, "10"));
      const theirs = [messageRow("one", 9, { text: "theirs" })];

      expect(
        yield* launched(root, { oneFile, account: "account-2" }, (launch) =>
          followed(launch, theirs, "20"),
        ),
      ).toEqual({ sync: "", ids: ["one"] });
      expect(tableRows(root, "SELECT id, seq FROM messages ORDER BY seq")).toEqual([
        { id: "one", seq: 1 },
        { id: "two", seq: 2 },
      ]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live.each(OTHER_KINDS)(
    "another account reads none of its $table and changes none of them",
    ({ table, stored, read }) =>
      Effect.gen(function* () {
        const root = yield* temporary;
        const kind = keyedBy<{ id: string; text: string } & typeof PLACED>(stored);
        const row = (text: string) => [{ id: "one", text, ...PLACED }];

        yield* launched(root, { oneFile }, ({ pool }) =>
          laidIn(pool, kind, read, row("mine"), { at: "10" }),
        );

        const kept = () => [
          tableRows(root, `SELECT * FROM ${table}`),
          tableRows(root, "SELECT * FROM sync_cursors"),
        ];

        const mine = kept();
        expect(mine.map((rows) => rows.length)).toEqual([1, 1]);

        const theirs = yield* launched(root, { oneFile, account: "account-2" }, ({ pool }) =>
          Effect.tap(readIn(pool, kind), () =>
            laidIn(pool, kind, read, row("theirs"), { at: "20" }),
          ),
        );

        expect(theirs).toBe(0);
        expect(kept()).toEqual(mine);
      }).pipe(Effect.scoped, Effect.provide(platform)),
  );
});

function failingOn(statement: string): OpenDatabaseAsync {
  const refused = (source: string) => {
    if (source.startsWith(statement)) throw new Error("the disk refused");
  };

  return async (name, options, directory) => {
    const database = await nodeOpenDatabaseAsync(name, options, directory);

    return {
      ...database,
      execAsync: async (source) => {
        refused(source);
        await database.execAsync(source);
      },
      runAsync: async (source, params) => {
        refused(source);

        return database.runAsync(source, params);
      },
    };
  };
}

it.live("an answer whose cursor cannot be kept keeps none of its rows", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    yield* launched(root, { oneFile: false }, (launch) => followed(launch, OLD, "10"));
    const openAsync = failingOn("INSERT OR REPLACE INTO sync_cursors");

    yield* launched(root, { oneFile: false, openAsync }, (launch) =>
      Effect.gen(function* () {
        yield* Effect.forkScoped(launch.messages.follow(CHAT));
        yield* launch.answered([...OLD, messageRow("three", 3)], "11");
        yield* Effect.sleep(50);
      }),
    );

    expect(keptIds(root)).toEqual(["one", "two"]);
    expect(
      (yield* launched(root, { oneFile: false }, (launch) => followed(launch, OLD, "12"))).sync,
    ).toBe("10");
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("an unsent reply leaves the device in the write that lands it as its ask's answer", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    const reply = { clientKey: "k1", threadRoot: "chat-root" };

    yield* launched(root, { oneFile: false }, ({ lay }) =>
      lay([messageRow("root", 1), messageRow("k1", UNSEQUENCED, reply)]),
    );
    expect(keptIds(root)).toEqual(["root", "k1"]);

    yield* launched(root, { oneFile: false }, ({ lay }) =>
      lay([messageRow("answer", 2, { ...reply, itemId: "item-1" })]),
    );
    expect(keptIds(root)).toEqual(["root", "answer"]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const ITEM = { agentId: null, itemId: "item-1" };

const ITEM_ROWS = Array.from({ length: 600 }, (_, at) => messageRow(`item-${at}`, at + 1, ITEM));

const ROOTS = Array.from({ length: 60 }, (_, at) => messageRow(`root-${at}`, at + 1_000));

const REPLIES = ROOTS.flatMap(({ id, seq }) =>
  [1, 2].map((nth) =>
    messageRow(`${id}-reply-${nth}`, seq * 10 + nth, { threadRoot: `chat-${id}` }),
  ),
);

it.live("an Inbox item draws its oldest message beside its newest", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    yield* launched(root, { oneFile: false }, ({ lay }) => lay(ITEM_ROWS));

    const ids = yield* launched(root, { oneFile: false }, ({ drawing }) =>
      Effect.flatMap(drawing(POOL_INDEX.ITEM, "item-1"), Queue.take),
    );

    expect(ids.at(0)).toBe("item-599");
    expect(ids.at(-1)).toBe("item-0");
    expect(ids.length).toBeLessThan(ITEM_ROWS.length);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("a chat's newest threads draw their latest replies, and older threads none", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    yield* launched(root, { oneFile: false }, ({ lay }) => lay([...ROOTS, ...REPLIES]));

    const threads = yield* launched(root, { oneFile: false }, ({ messages }) =>
      Effect.gen(function* () {
        const told = yield* Queue.unbounded<ReadonlyMap<string, readonly { id: string }[]>>();
        yield* Effect.forkScoped(
          messages.drawnReplies(AGENT, (drawn) => Queue.offerUnsafe(told, drawn)),
        );

        return yield* until(told, (drawn) => drawn.size > 0);
      }),
    );

    expect([...threads.keys()].toSorted()).toEqual(
      ROOTS.slice(-50)
        .map(({ id }) => `chat-${id}`)
        .toSorted(),
    );
    expect(threads.get("chat-root-59")?.map(({ id }) => id)).toEqual([
      "root-59-reply-2",
      "root-59-reply-1",
      "root-59",
    ]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const rowsFrom = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => messageRow(`m-${from + at}`, from + at));

it.live("an older page draws as it lands, without waiting for another change", () =>
  Effect.gen(function* () {
    const root = yield* temporary;

    yield* launched(root, { oneFile: false }, (launch) =>
      Effect.gen(function* () {
        const drawn = yield* launch.drawing(POOL_INDEX.CHAT, AGENT);
        const older = Effect.forkScoped(launch.messages.older(POOL_INDEX.CHAT, AGENT));
        yield* launch.answered(rowsFrom(100, 150), "10");
        yield* until(drawn, (ids) => ids.length === 51);

        yield* older;
        expect((yield* launch.paged(rowsFrom(49, 99), "10")).before).toBe("100");
        yield* until(drawn, (ids) => ids.length === 102);

        yield* older;
        expect((yield* launch.paged(rowsFrom(1, 48), "10")).before).toBe("49");
        yield* until(drawn, (ids) => ids.length === 150);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

interface Thread {
  readonly id: string;
  readonly agentId: string;
  readonly latestSeq: number;
  readonly rootMessageId: string;
}

it.live("threads tied where the window ends draw in the order the query asked for", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    const kind = keyedBy<Thread>(DEVICE_STORED.MANAGER_THREAD);

    const threads = Array.from({ length: 9 }, (_, at): Thread => {
      const id = `thread-${at}`;

      return { id, agentId: AGENT, latestSeq: at === 8 ? 2 : 1, rootMessageId: id };
    });

    yield* launched(root, { oneFile: false }, ({ pool }) =>
      laidIn(pool, kind, CHAT_KEPT_READ.MANAGER_THREADS, threads),
    );

    const drawn = yield* launched(root, { oneFile: false }, ({ pool }) =>
      Effect.gen(function* () {
        const collection = yield* pool.collection(kind);

        const query = createLiveQueryCollection((q) =>
          q
            .from({ thread: collection })
            .orderBy(({ thread }) => thread.latestSeq, "desc")
            .orderBy(({ thread }) => thread.rootMessageId, "asc")
            .limit(4),
        );

        yield* Effect.promise(() => query.preload());
        const ids = query.toArray.map(({ id }) => id);
        yield* Effect.promise(() => query.cleanup());

        return ids;
      }),
    );

    expect(drawn).toEqual(["thread-8", "thread-0", "thread-1", "thread-2"]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const CHAT_TABLES =
  /(?:FROM|INTO|JOIN) (?:main\.)?(?:messages|turns|manager_threads|transcript_heads|sync_cursors)\b/;

const WHOLE_TABLES = ["manager_threads", "turns"].map((table) => `SELECT payload FROM ${table}`);

const isSlow = (step: string) =>
  (step.includes("SCAN") && !step.startsWith("SCAN json_each ")) ||
  step.includes("USE TEMP B-TREE");

it.live("only a whole table's read scans, and none sorts", () =>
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
        getAllSync: (source, params) => {
          statements.add(source);

          return database.getAllSync(source, params);
        },
      };
    };

    yield* launched(root, { oneFile: false, openAsync }, (launch) =>
      Effect.gen(function* () {
        const { pool, messages, lay, drawing } = launch;
        statements.clear();
        yield* lay([...ITEM_ROWS, ...ROOTS, ...REPLIES, messageRow("k1", UNSEQUENCED)]);
        yield* followed(launch, ROOTS, "10");
        yield* Effect.flatMap(drawing(POOL_INDEX.ITEM, "item-1"), Queue.take);
        yield* messages.now({ agentId: AGENT });
        yield* messages.now({ agentId: AGENT, root: "chat-root-1" });
        yield* messages.dropLocals(["k1"]);

        for (const draw of [
          (told: () => void) => messages.drawnReplies(AGENT, told),
          (told: () => void) => messages.drawnThread({ agentId: AGENT, root: "chat-root-1" }, told),
        ]) {
          const told = yield* Queue.unbounded<void>();
          yield* Effect.forkScoped(draw(() => void Queue.offerUnsafe(told, undefined)));
          yield* Queue.take(told);
        }

        const turns = yield* pool.collection(
          keyedBy<{ id: string; agentId: string; call: string; seq: number }>(DEVICE_STORED.TURN),
        );

        const threads = yield* pool.collection(
          keyedBy<{ id: string; agentId: string; latestSeq: number }>(DEVICE_STORED.MANAGER_THREAD),
        );

        const heads = yield* pool.collection(
          keyedBy<{ id: string }>(DEVICE_STORED.TRANSCRIPT_HEAD),
        );

        const queries = [
          createLiveQueryCollection((q) => q.from({ turn: turns })),
          createLiveQueryCollection((q) =>
            q
              .from({ turn: turns })
              .where(({ turn }) => eq(turn.agentId, AGENT))
              .where(({ turn }) => eq(turn.call, "own"))
              .orderBy(({ turn }) => turn.seq, "desc")
              .limit(50),
          ),
          createLiveQueryCollection((q) => q.from({ thread: threads })),
          createLiveQueryCollection((q) =>
            q
              .from({ thread: threads })
              .orderBy(({ thread }) => thread.latestSeq, "desc")
              .limit(50),
          ),
          createLiveQueryCollection((q) =>
            q.from({ head: heads }).where(({ head }) => eq(head.id, AGENT)),
          ),
        ];

        for (const query of queries) {
          yield* Effect.promise(() => query.preload());
          yield* Effect.promise(() => query.cleanup());
        }
      }),
    );

    const ran = [...statements].filter((sql) => CHAT_TABLES.test(sql));

    const slow = ran.filter((sql) =>
      tableRows(root, `EXPLAIN QUERY PLAN ${sql}`).some(({ detail }) => isSlow(String(detail))),
    );

    expect(ran.length).toBeGreaterThan(20);
    expect(slow.toSorted()).toEqual(WHOLE_TABLES);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
