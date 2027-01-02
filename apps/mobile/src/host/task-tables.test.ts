import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { TaskListLiveRows } from "@repo/features/task-list-live";
import { DEVICE_STORED, TASK_KEPT_READ } from "@repo/host/device-stored";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import {
  AGENT,
  type LiveTaskList,
  PLAN,
  taskListCollections,
} from "@repo/host/task-list-collections";
import { agentListRow, planListRow } from "@repo/host/testing/task-list-rows";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  entityPool,
  ephemeral,
  HELD_MARK,
  NOT_KEPT,
  ROWS_IN_COLLECTION,
  type RowKind,
  type StoredKind,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/react-db";
import { Effect, Layer, type Scope } from "effect";
import { describe, expect } from "vitest";
import type { OpenDatabaseAsync } from "./expo-connections.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";

const ACCOUNT = "account-1";

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const temporary = temporaryDirectoryScoped();

const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

const plan = (index: number, fields: Partial<TaskListLiveRows["tasks"][number]> = {}) => ({
  ...planListRow(uuid(index), `Task ${index}`),
  createdAt: index,
  updatedAt: index,
  number: index,
  ...fields,
});

const agent = (
  index: number,
  task: number,
  fields: Partial<TaskListLiveRows["agents"][number]> = {},
) => ({
  ...agentListRow(uuid(task), index),
  id: uuid(1_000 + index),
  ...fields,
});

const LISTED: TaskListLiveRows = {
  tasks: [
    ...Array.from({ length: 150 }, (_, index) => plan(index)),
    plan(150, { parentTaskId: uuid(1), pinnedAt: 5 }),
  ],
  agents: [
    ...Array.from({ length: 150 }, (_, index) => agent(index, index)),
    agent(150, 1, { archivedAt: 9, archivedBy: { by: "member", userId: "user-dana" } }),
    agent(151, 2, { worksFor: ["user-ari", "user-dana"] }),
  ],
};

const COLD: TaskListLiveRows = {
  tasks: [plan(500, { status: "done" })],
  agents: [agent(500, 500)],
};

const KEPT = { at: "10", taskWorkspaces: ["workspace-personal"] };

const LATER = { at: "20", taskWorkspaces: ["workspace-personal"] };

interface DetailRow {
  readonly id: string;
  readonly taskId?: string;
  readonly agentId?: string;
  readonly page?: { readonly id: string };
  readonly createdAt?: number;
  readonly at?: number;
  readonly text: string;
}

interface Detail {
  readonly stored: StoredKind;
  readonly table: string;
  readonly rows: readonly DetailRow[];
  readonly by: "id" | "taskId" | "agentId";
  readonly value: string;
  readonly found: readonly string[];
}

const DETAILS: readonly Detail[] = [
  {
    stored: DEVICE_STORED.TASK_RECORD,
    table: "task_records",
    rows: [
      { id: "t1", text: "# One" },
      { id: "t2", text: "# Two" },
    ],
    by: "id",
    value: "t1",
    found: ["t1"],
  },
  {
    stored: DEVICE_STORED.COMMENT_THREAD,
    table: "comment_threads",
    rows: [
      { id: "c1", taskId: "t1", createdAt: 1, text: "on the description" },
      { id: "c2", taskId: "t1", page: { id: "p1" }, createdAt: 2, text: "on a page of it" },
      { id: "c3", page: { id: "p2" }, createdAt: 3, text: "on an agent's page" },
    ],
    by: "taskId",
    value: "t1",
    found: ["c1", "c2"],
  },
  {
    stored: DEVICE_STORED.PAGE,
    table: "pages",
    rows: [
      { id: "p1", taskId: "t1", at: 1, text: "Plan" },
      { id: "p2", agentId: "a1", at: 2, text: "Report" },
    ],
    by: "agentId",
    value: "a1",
    found: ["p2"],
  },
  {
    stored: DEVICE_STORED.REVISION,
    table: "revisions",
    rows: [
      { id: "t1", text: "first" },
      { id: "t2", text: "second" },
    ],
    by: "id",
    value: "t2",
    found: ["t2"],
  },
];

const OPENED = { opened: ["t2", "t1"] };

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

  const stoodOn = <Row extends { readonly id: string }>(stored: StoredKind) => {
    const kind: RowKind<Row, never> = { key: ({ id }) => id, stored, drawn: () => undefined };

    return Effect.map(
      pool.stand(kind, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept:
          stored === DEVICE_STORED.REVISION
            ? { name: TASK_KEPT_READ.REVISIONS, kind: stored.name, row: ROWS_IN_COLLECTION }
            : ephemeral(NOT_KEPT.POOL),
        owns: true,
      }),
      (rows) => ({ kind, rows }),
    );
  };

  const listed = Effect.gen(function* () {
    let drawn: LiveTaskList | undefined;

    const list = yield* taskListCollections({
      pool,
      draw: (read) => {
        drawn = read;
      },
      txWait: () => undefined,
      readAgain: () => Effect.succeed(undefined),
    });

    yield* list.keptRestored;

    return {
      list,
      stored: list.stored()?.kept,
      tasks: () => drawn?.list.tasks ?? [],
      agents: () => drawn?.taskAgents ?? [],
    };
  });

  const settled = Effect.sleep(20);

  const listLaid = (rows: TaskListLiveRows, cursor: typeof KEPT, cold?: TaskListLiveRows) =>
    Effect.gen(function* () {
      const { list } = yield* listed;
      yield* list.answer(rows, undefined, undefined, cursor);

      if (cold !== undefined) yield* list.cold(cold, list.mark());
      yield* settled;
    });

  const detailsLaid = Effect.forEach(
    DETAILS,
    ({ stored, rows: laid }) =>
      Effect.gen(function* () {
        const { rows } = yield* stoodOn<DetailRow>(stored);

        yield* rows.answer(laid, {
          gone: [],
          ...(stored === DEVICE_STORED.REVISION ? { cursor: OPENED } : undefined),
        });
        yield* rows.accepted;
      }),
    { discard: true },
  );

  const detailsRead = Effect.forEach(DETAILS, ({ stored, by, value }) =>
    Effect.gen(function* () {
      const { kind, rows } = yield* stoodOn<DetailRow>(stored);
      const collection = yield* pool.collection(kind);

      const query = createLiveQueryCollection((q) =>
        q.from({ row: collection }).where(({ row }) => eq(row[by], value)),
      );

      yield* Effect.promise(() => query.preload());
      const found = ids(query.toArray);
      yield* Effect.promise(() => query.cleanup());

      const now = pool.rowsNow(kind, { where: { [by]: value } });

      return { found, now: now === undefined ? undefined : ids(now), marks: rows.stored };
    }),
  );

  const warmed = Effect.andThen(pool.warm(AGENT), pool.warm(PLAN));

  return { listed, listLaid, detailsLaid, detailsRead, warmed };
});

const launched = <A, Failure>(
  root: string,
  build: Build,
  step: (
    launch: Effect.Success<ReturnType<typeof opened>>,
  ) => Effect.Effect<A, Failure, Scope.Scope>,
) => Effect.scoped(Effect.flatMap(opened(root, build), step));

const edited = (root: string, sql: string) => {
  const database = new DatabaseSync(join(root, "accounts", ACCOUNT, "account.sqlite"));
  database.exec(sql);
  database.close();
};

const tableRows = (root: string, sql: string, file = "account.sqlite") => {
  const database = new DatabaseSync(join(root, "accounts", ACCOUNT, file), { readOnly: true });
  const rows = database.prepare(sql).all();
  database.close();

  return rows;
};

const TABLES = ["tasks", "agents", ...DETAILS.map(({ table }) => table)];

const cursorsIn = (root: string) =>
  tableRows(root, "SELECT table_name, read, workspace FROM sync_cursors ORDER BY 1, 2, 3").map(
    (row) => Object.values(row).join(" ").trim(),
  );

const EVERY_CURSOR = [
  `agents ${HELD_MARK} ${TASK_KEPT_READ.COLD_AGENTS}`,
  `agents ${HELD_MARK} ${TASK_KEPT_READ.AGENTS}`,
  `agents ${TASK_KEPT_READ.AGENTS}`,
  `revisions ${TASK_KEPT_READ.REVISIONS}`,
  `tasks ${HELD_MARK} ${TASK_KEPT_READ.COLD_PLANS}`,
  `tasks ${HELD_MARK} ${TASK_KEPT_READ.PLANS}`,
  `tasks ${TASK_KEPT_READ.PLANS}`,
];

const readBack = (launch: Effect.Success<ReturnType<typeof opened>>) =>
  Effect.gen(function* () {
    const read = yield* launch.listed;
    yield* read.list.restore(uuid(500));
    yield* Effect.sleep(20);

    return {
      stored: read.stored,
      tasks: read.tasks(),
      agents: read.agents(),
      details: yield* launch.detailsRead,
    };
  });

const MODES = [
  { mode: "collections.sqlite beside the account file", oneFile: false },
  { mode: "one account file", oneFile: true },
];

describe.each(MODES)("tasks and agents on a phone with $mode", ({ oneFile }) => {
  const collectionsFile = oneFile ? "account.sqlite" : "collections.sqlite";

  const legacyRows = (root: string) =>
    tableRows(
      root,
      `SELECT registry.table_name AS name FROM cache_generation AS generation
JOIN collection_registry AS registry ON registry.collection_id = generation.physical_id
WHERE generation.retired = 0 ORDER BY generation.logical_id`,
      collectionsFile,
    ).map(({ name }) => tableRows(root, `SELECT * FROM "${String(name)}"`, collectionsFile));

  const before = (root: string) =>
    launched(root, { oneFile, inTables: false }, ({ listLaid, detailsLaid }) =>
      Effect.andThen(listLaid(LISTED, KEPT, COLD), detailsLaid),
    );

  it.live("an upgrade offline draws what the older build drew, and leaves the old file be", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* before(root);
      const older = yield* launched(root, { oneFile, inTables: false }, readBack);
      const left = legacyRows(root);
      const upgraded = yield* launched(root, { oneFile }, readBack);

      expect(ids(older.tasks)).toEqual(ids([...LISTED.tasks, ...COLD.tasks]));
      expect(ids(older.agents)).toEqual(ids([...LISTED.agents, ...COLD.agents]));
      expect(upgraded.stored).toEqual(KEPT);
      expect(upgraded.tasks).toEqual(older.tasks);
      expect(upgraded.agents).toEqual(older.agents);
      expect(upgraded.details).toEqual(
        DETAILS.map(({ stored, found }) => ({
          found,
          now: found,
          marks: stored === DEVICE_STORED.REVISION ? OPENED : undefined,
        })),
      );
      expect(cursorsIn(root)).toEqual(EVERY_CURSOR);
      expect(legacyRows(root)).toEqual(left);
      expect(
        tableRows(
          root,
          `SELECT user_id FROM agent_works_for WHERE agent_id = '${uuid(1_151)}' ORDER BY user_id`,
        ),
      ).toEqual([{ user_id: "user-ari" }, { user_id: "user-dana" }]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("a return to main and forward again draws what main last kept", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* before(root);
      yield* launched(root, { oneFile }, readBack);

      const later = { ...LISTED, tasks: [...LISTED.tasks.slice(1), plan(600)] };
      yield* launched(root, { oneFile, inTables: false }, ({ listLaid }) => listLaid(later, LATER));
      edited(
        root,
        `${TABLES.map((table) => `DELETE FROM ${table};`).join("\n")}
DELETE FROM sync_cursors WHERE table_name IN (${TABLES.map((table) => `'${table}'`).join()});
UPDATE meta SET value = '2' WHERE key IN (${TABLES.map((table) => `'schema_version:${table}'`).join()});`,
      );

      const forward = yield* launched(root, { oneFile }, readBack);

      expect(forward.stored).toEqual(LATER);
      expect(ids(forward.tasks)).toEqual(ids([...later.tasks, ...COLD.tasks]));
      expect(forward.details.map(({ found }) => found)).toEqual(DETAILS.map(({ found }) => found));
      expect(cursorsIn(root)).toEqual(EVERY_CURSOR);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("tasks that cannot be carried over keep no cursor, and the next answer is kept", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* before(root);

      const openAsync: OpenDatabaseAsync = async (name, options, directory) => {
        const database = await nodeOpenDatabaseAsync(name, options, directory);

        return {
          ...database,
          execAsync: async (source) => {
            if (source.startsWith("INSERT INTO main.tasks")) throw new Error("the disk refused");
            await database.execAsync(source);
          },
        };
      };

      const failed = yield* launched(root, { oneFile, openAsync }, readBack);
      expect([failed.stored, tableRows(root, "SELECT id FROM tasks")]).toEqual([undefined, []]);
      expect(cursorsIn(root).filter((cursor) => cursor.startsWith("tasks"))).toEqual([]);

      yield* launched(root, { oneFile }, ({ listLaid }) => listLaid(LISTED, LATER));
      const next = yield* launched(root, { oneFile }, readBack);
      expect([next.stored, ids(next.tasks).length]).toEqual([LATER, LISTED.tasks.length]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );

  it.live("another account reads none of it and changes none of it", () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, { oneFile }, ({ listLaid, detailsLaid }) =>
        Effect.andThen(listLaid(LISTED, KEPT), detailsLaid),
      );

      const mine = () =>
        [...TABLES, "sync_cursors"].map((table) => tableRows(root, `SELECT * FROM ${table}`));

      const kept = mine();

      const theirs = yield* launched(root, { oneFile, account: "account-2" }, (launch) =>
        Effect.gen(function* () {
          const read = yield* readBack(launch);
          yield* launch.listLaid({ tasks: [plan(0, { name: "theirs" })], agents: [] }, LATER);

          return read;
        }),
      );

      expect([theirs.stored, theirs.tasks, theirs.agents]).toEqual([undefined, [], []]);
      expect(theirs.details.map(({ found }) => found)).toEqual(DETAILS.map(() => []));
      expect(mine()).toEqual(kept);
    }).pipe(Effect.scoped, Effect.provide(platform)),
  );
});

const STORED_PLAN = DEVICE_STORED.PLAN;

it.live("rows kept at a version still read stay drawn, and are asked for again whole", () =>
  Effect.gen(function* () {
    const inFile = yield* temporary;
    yield* launched(inFile, { oneFile: true, inTables: false }, ({ listLaid }) =>
      listLaid(LISTED, KEPT),
    );
    edited(
      inFile,
      `UPDATE collection_registry SET schema_version = ${STORED_PLAN.readsFrom}
WHERE collection_id IN (SELECT physical_id FROM cache_generation WHERE logical_id = '${STORED_PLAN.name}')`,
    );

    const inTable = yield* temporary;
    yield* launched(inTable, { oneFile: true }, ({ listLaid }) => listLaid(LISTED, KEPT));
    edited(
      inTable,
      `UPDATE meta SET value = replace(value, '.${STORED_PLAN.version}', '.${STORED_PLAN.readsFrom}') WHERE key = 'schema_version:tasks'`,
    );

    for (const root of [inFile, inTable]) {
      const read = yield* launched(root, { oneFile: true }, readBack);
      expect([read.stored, ids(read.tasks)]).toEqual([undefined, ids(LISTED.tasks)]);
    }
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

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
        getAllSync: (source, params) => {
          statements.add(source);

          return database.getAllSync(source, params);
        },
        getAllAsync: (source, params) => {
          statements.add(source);

          return database.getAllAsync(source, params);
        },
      };
    };

    yield* launched(root, { oneFile: false }, ({ listLaid, detailsLaid }) =>
      Effect.andThen(listLaid(LISTED, KEPT, COLD), detailsLaid),
    );
    yield* launched(root, { oneFile: false, openAsync }, (launch) =>
      Effect.gen(function* () {
        statements.clear();
        yield* launch.warmed;
        yield* readBack(launch);
        yield* launch.listLaid({ ...LISTED, tasks: LISTED.tasks.slice(1) }, LATER);
      }),
    );

    const named = new RegExp(`\\b(?:${TABLES.join("|")}|sync_cursors)\\b`, "u");
    const read = [...statements].filter((sql) => named.test(sql));

    const slow = read.filter((sql) =>
      tableRows(root, `EXPLAIN QUERY PLAN ${sql}`).some(({ detail }) => isSlow(String(detail))),
    );

    expect(read.length).toBeGreaterThan(12);
    expect(read.some((sql) => sql.includes("ORDER BY updated_at DESC"))).toBe(true);
    expect(slow.toSorted()).toEqual([
      "SELECT id FROM agents",
      "SELECT id FROM tasks",
      "SELECT payload FROM agents",
      "SELECT payload FROM tasks",
    ]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
