import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { AccountSql, SqlStatement } from "@repo/host/account-sql";
import { CHAT_KEPT_READ, DEVICE_STORED } from "@repo/host/device-stored";
import { messageRow } from "@repo/host/testing/message-row";
import { poolOn } from "@repo/host/testing/pool-on-disk";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  type EntityPool,
  invalidationBus,
  ROWS_IN_COLLECTION,
  type RowKind,
  type StoredKind,
} from "@repo/sync";
import {
  ENTITY_KIND,
  type EntityRows,
  MESSAGE_VIEWPORT,
  type MessageColumns,
  UNSEQUENCED,
} from "@repo/sync/store-contract";
import { Effect } from "effect";
import { describe, expect } from "vitest";
import { nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";
import { sqliteQueryEngine, sqliteRowStore } from "./sqlite-row-store.js";
import { syncedAccountOpened } from "./synced-account.js";
import { tablesCarriedOver } from "./tables-carried.js";

const chatCarriedOver = (sql: AccountSql, other?: string) =>
  tablesCarriedOver(
    sql,
    other,
    (_migration, step) => step(),
    (cause) => Promise.reject(cause),
  );

const said = (id: string, seq: number, change: Partial<MessageColumns> = {}) => ({
  ...messageRow(id, seq),
  files: [],
  topLevel: true,
  ...change,
});

const UNSENT_REPLY = {
  clientKey: "k1",
  chatId: null,
  threadRoot: "chat-root",
  topLevel: false,
};

const MESSAGES = [
  said("root", 1, { chatId: "chat-root", pinnedAt: 5 }),
  said("ask", 2, { agentId: null, itemId: "i1", item: { agentId: "manager-a" } }),
  said("k1", UNSEQUENCED, UNSENT_REPLY),
];

const TURNS = [{ id: "t1", agentId: "a1", call: "own", seq: 3, text: "built" }];

const HEADS = [{ id: "a1", head: { status: "done" } }];

const THREADS = [{ id: "root", agentId: "manager-a", latestSeq: 4 }];

const MESSAGE_MARKS = { cursors: { item: {}, chat: { "manager-a": { top: "7", roots: {} } } } };

const TURN_MARKS = { opened: [{ agentId: "a1", call: "own", cursor: "8" }] };

const THREAD_MARKS = { cursor: "9", floor: 1 };

const marksAt = (read: string) => ({ read, workspace: undefined });

const kept = <Row extends { readonly id: string }>(
  pool: EntityPool,
  stored: StoredKind,
  read: string,
  rows: readonly Row[],
  cursor?: typeof MESSAGE_MARKS | typeof TURN_MARKS | typeof THREAD_MARKS,
) =>
  Effect.gen(function* () {
    const kind: RowKind<Row, never> = { key: (row) => row.id, stored, drawn: () => undefined };

    const held = yield* pool.stand(kind, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: { name: read, kind: stored.name, row: ROWS_IN_COLLECTION },
      owns: true,
    });

    yield* held.answer(rows, { gone: [], cursor });
    yield* held.accepted;
  });

const keptBefore = Effect.fnUntraced(function* (
  file: string,
  messages: StoredKind = DEVICE_STORED.MESSAGE,
) {
  const { pool, close } = yield* poolOn(file);
  const { TURN, TRANSCRIPT_HEAD, MANAGER_THREAD } = DEVICE_STORED;

  yield* Effect.scoped(
    Effect.all([
      kept(pool, messages, CHAT_KEPT_READ.MESSAGES, MESSAGES, MESSAGE_MARKS),
      kept(pool, TURN, CHAT_KEPT_READ.TURNS, TURNS, TURN_MARKS),
      kept(pool, TRANSCRIPT_HEAD, CHAT_KEPT_READ.TRANSCRIPT_HEADS, HEADS),
      kept(pool, MANAGER_THREAD, CHAT_KEPT_READ.MANAGER_THREADS, THREADS, THREAD_MARKS),
    ]),
  );
  yield* close;
});

const folder = Effect.provide(temporaryDirectoryScoped(), NodeFileSystem.layer);

const NO_COLUMNS = () => ({});

const openedIn = Effect.fnUntraced(function* (root: string) {
  const database = yield* syncedAccountOpened(nodeOpenDatabaseAsync, `${root}/account.sqlite`);

  const store = sqliteRowStore<EntityRows>({
    database,
    bus: invalidationBus(),
    kinds: {
      turn: {},
      message: {},
      plan: {},
      agent: {},
      manager_thread: {},
      transcript_head: {},
      inbox_thread: {},
      inbox_message: {},
      task_record: {},
      comment_thread: {},
      page: {},
      revision: {},
    },
    hostColumns: {
      turn: NO_COLUMNS,
      message: NO_COLUMNS,
      plan: NO_COLUMNS,
      agent: NO_COLUMNS,
      manager_thread: NO_COLUMNS,
      transcript_head: NO_COLUMNS,
      inbox_thread: NO_COLUMNS,
      inbox_message: () => ({ words: "" }),
      task_record: NO_COLUMNS,
      comment_thread: NO_COLUMNS,
      page: NO_COLUMNS,
      revision: NO_COLUMNS,
    },
  });

  const tables = Effect.promise(async () =>
    Object.fromEntries(
      await Promise.all(
        ["messages", "turns", "transcript_heads", "manager_threads"].map(async (table) => [
          table,
          (await database.read(`SELECT * FROM ${table} ORDER BY id`)).map((row) => ({
            ...row,
            payload: JSON.parse(String(row.payload)),
          })),
        ]),
      ),
    ),
  );

  const cursors = Effect.promise(async () =>
    (await database.read("SELECT * FROM sync_cursors ORDER BY read")).map((row) => ({
      ...row,
      cursor: JSON.parse(String(row.cursor)),
    })),
  );

  return { database, store, engine: sqliteQueryEngine<EntityRows>(database), tables, cursors };
});

const MOVED_CURSORS = [
  {
    read: CHAT_KEPT_READ.MANAGER_THREADS,
    workspace: "",
    table_name: "manager_threads",
    cursor: THREAD_MARKS,
  },
  {
    read: CHAT_KEPT_READ.MESSAGES,
    workspace: "",
    table_name: "messages",
    cursor: MESSAGE_MARKS,
  },
  { read: CHAT_KEPT_READ.TURNS, workspace: "", table_name: "turns", cursor: TURN_MARKS },
];

const PLACES = [
  { place: "account.sqlite itself", file: "account.sqlite", beside: false },
  { place: "collections.sqlite beside it", file: "collections.sqlite", beside: true },
];

describe.each(PLACES)("chat rows kept in $place", ({ file, beside }) => {
  const carriedIn = (root: string) => (beside ? `${root}/${file}` : undefined);

  it.effect("land as the store writes them, with the cursors they were kept under", () =>
    Effect.gen(function* () {
      const root = yield* folder;
      yield* keptBefore(`${root}/${file}`);
      const carried = yield* openedIn(root);
      yield* Effect.promise(() => chatCarriedOver(carried.database.sql, carriedIn(root)));

      const written = yield* openedIn(yield* folder);
      yield* written.store.commit([
        { kind: ENTITY_KIND.MESSAGE, upserts: MESSAGES, deletes: [] },
        { kind: ENTITY_KIND.TURN, upserts: TURNS, deletes: [] },
        { kind: ENTITY_KIND.TRANSCRIPT_HEAD, upserts: HEADS, deletes: [] },
        { kind: ENTITY_KIND.MANAGER_THREAD, upserts: THREADS, deletes: [] },
      ]);

      expect(yield* carried.tables).toEqual(yield* written.tables);
      expect(yield* carried.cursors).toEqual(MOVED_CURSORS);
    }),
  );

  it.effect("a copy that fails partway leaves no row and no cursor, and the next lands both", () =>
    Effect.gen(function* () {
      const root = yield* folder;
      yield* keptBefore(`${root}/${file}`);
      const { database, tables, cursors } = yield* openedIn(root);
      const { sql } = database;
      let steps = 0;

      yield* Effect.promise(() =>
        chatCarriedOver(
          {
            ...sql,
            batch: async (statements, other) => {
              steps = Math.max(steps, statements.length);
              await sql.batch(statements, other);
            },
          },
          carriedIn(root),
        ),
      );
      const whole = yield* tables;
      expect(steps).toBeGreaterThan(1);

      const cleared = Effect.promise(() =>
        database.write([
          ...["messages", "turns", "transcript_heads", "manager_threads", "sync_cursors"].map(
            (table): SqlStatement => ({ sql: `DELETE FROM ${table}` }),
          ),
          { sql: "DELETE FROM meta WHERE key = 'chat_carried'" },
        ]),
      );

      for (let killedAt = 0; killedAt <= steps; killedAt += 1) {
        yield* cleared;

        const failed = yield* Effect.exit(
          Effect.tryPromise(() =>
            chatCarriedOver(
              {
                ...sql,
                batch: (statements, other) =>
                  sql.batch(statements.toSpliced(killedAt, 0, { sql: "SELECT broken" }), other),
              },
              carriedIn(root),
            ),
          ),
        );

        expect(failed._tag).toBe("Failure");
        expect(yield* cursors).toEqual([]);
        expect(Object.values(yield* tables).flat()).toEqual([]);
      }

      yield* Effect.promise(() => chatCarriedOver(sql, carriedIn(root)));
      expect(yield* tables).toEqual(whole);
      expect(yield* cursors).toEqual(MOVED_CURSORS);
    }),
  );

  it.effect("come over once, so an older copy never lands over newer rows", () =>
    Effect.gen(function* () {
      const root = yield* folder;
      yield* keptBefore(`${root}/${file}`);
      const { database, store } = yield* openedIn(root);
      const kind = ENTITY_KIND.MESSAGE;
      const cursor = { ...marksAt(CHAT_KEPT_READ.MESSAGES), value: "newer" };
      yield* Effect.promise(() => chatCarriedOver(database.sql, carriedIn(root)));
      yield* store.commit([{ kind, upserts: [], deletes: ["ask"], cursor }]);
      yield* Effect.promise(() => chatCarriedOver(database.sql, carriedIn(root)));

      expect(yield* store.getByKeys(kind, ["ask"])).toEqual(new Map());
      expect(yield* store.getCursor(cursor)).toBe("newer");
    }),
  );
});

it.effect("rows kept under another version stay behind, and so does their cursor", () =>
  Effect.gen(function* () {
    const root = yield* folder;
    const { name, version } = DEVICE_STORED.MESSAGE;
    yield* keptBefore(`${root}/account.sqlite`, { name, version: version - 1 });
    const { database, tables, cursors } = yield* openedIn(root);
    yield* Effect.promise(() => chatCarriedOver(database.sql));

    expect((yield* tables).messages).toEqual([]);
    expect(yield* cursors).toEqual(
      MOVED_CURSORS.filter(({ table_name }) => table_name !== "messages"),
    );
  }),
);

it.effect("an account that kept no chat starts with empty tables", () =>
  Effect.gen(function* () {
    const { database, tables, cursors } = yield* openedIn(yield* folder);
    yield* Effect.promise(() => chatCarriedOver(database.sql));
    expect(Object.values(yield* tables).flat()).toEqual([]);
    expect(yield* cursors).toEqual([]);
  }),
);

it.effect(
  "a carried reply leaves with the ask's answer it lands as, or stays with its cursor",
  () =>
    Effect.gen(function* () {
      const root = yield* folder;
      yield* keptBefore(`${root}/account.sqlite`);
      const { database, store, engine } = yield* openedIn(root);
      yield* Effect.promise(() => chatCarriedOver(database.sql));
      const kind = ENTITY_KIND.MESSAGE;
      const answer = said("answer", 9, { ...UNSENT_REPLY, itemId: "i1" });
      const cursor = { ...marksAt(CHAT_KEPT_READ.MESSAGES), value: "moved" };
      const held = yield* store.getCursor(cursor);

      const where = {
        by: MESSAGE_VIEWPORT.THREAD,
        agentId: "manager-a",
        root: "chat-root",
      } as const;

      const drawn = Effect.map(engine.viewport({ kind, where, limit: 5 }), ({ rows }) =>
        rows.map(({ id }) => id),
      );

      yield* Effect.flip(
        store.commit([
          {
            kind,
            upserts: [answer, { ...answer, id: "bad", seq: Number.NaN }],
            deletes: [],
            cursor,
          },
        ]),
      );
      expect([yield* drawn, yield* store.getCursor(cursor)]).toEqual([["k1"], held]);

      yield* store.commit([{ kind, upserts: [answer], deletes: [], cursor }]);
      expect([yield* drawn, yield* store.getCursor(cursor)]).toEqual([["answer"], "moved"]);
    }),
);
