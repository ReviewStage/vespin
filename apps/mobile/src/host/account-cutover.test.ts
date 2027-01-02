import { cpSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import { earlierOutboxLaid } from "@repo/host/testing/earlier-outbox";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer, type Scope } from "effect";
import { expect } from "vitest";
import type { OpenDatabaseAsync } from "./expo-connections.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";

const ACCOUNT = "account-1";

const BUILD = { PREVIOUS: "previous", THIS: "this", ONE_FILE: "one-file" } as const;

type Build = (typeof BUILD)[keyof typeof BUILD];

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const syncOpenRefused: typeof nodeOpenDatabase = () => {
  throw new Error("this build opens no synchronous database");
};

const backendOf = (root: string, build: Build, openAsync = nodeOpenDatabaseAsync) => {
  const { account, ...earlier } = expoSqliteDriver(
    build === BUILD.PREVIOUS ? nodeOpenDatabase : syncOpenRefused,
    openAsync,
    undefined,
    () => Promise.resolve(build === BUILD.ONE_FILE),
  );

  return sqliteBackend(root).pipe(
    Effect.provideService(
      LocalDatabaseDriver,
      build === BUILD.PREVIOUS ? earlier : { ...earlier, account },
    ),
  );
};

type Backend = Effect.Success<ReturnType<typeof backendOf>>;

type Opened = Effect.Success<ReturnType<Backend["open"]>>;

const launched = <A, Failure>(
  root: string,
  build: Build,
  step: (opened: Opened) => Effect.Effect<A, Failure, Scope.Scope>,
  openAsync?: OpenDatabaseAsync,
) =>
  Effect.scoped(
    Effect.flatMap(backendOf(root, build, openAsync), (backend) =>
      Effect.flatMap(backend.open(ACCOUNT), step),
    ),
  );

const draftsOf = ({ drafts }: Opened) =>
  drafts === undefined ? Effect.die("the phone keeps no drafts") : Effect.succeed(drafts);

const draft = (id: string) => ({ id, draft: "Mine.", base: "", current: "" });

const drafted = (opened: Opened, id: string) =>
  Effect.flatMap(draftsOf(opened), (drafts) => drafts.kept(id, JSON.stringify(draft(id))));

const settled = (opened: Opened, id: string) =>
  Effect.flatMap(draftsOf(opened), (drafts) => drafts.settled(id));

const LIST = { read: "taskList", kind: "task", workspace: "w1" } as const;

const TASK = { id: "t1", name: "First" };

const listed = (opened: Opened) =>
  opened.rows.answered({
    ...LIST,
    upserted: [{ key: TASK.id, row: TASK }],
    deleted: [],
    held: { every: [TASK.id] },
    cursor: { syncId: "7" },
  });

const filled = (opened: Opened) =>
  Effect.gen(function* () {
    yield* listed(opened);

    for (const id of ["t1", "t2", "t3"]) yield* drafted(opened, id);
    yield* settled(opened, "t2");
  });

const keptBy = (opened: Opened) =>
  Effect.gen(function* () {
    return {
      drafts: yield* (yield* draftsOf(opened)).restored,
      list: yield* opened.rows.loaded(LIST),
    };
  });

const FILLED = {
  drafts: [draft("t1"), draft("t3")],
  list: { rows: [TASK], cursor: { syncId: "7" } },
};

const temporary = temporaryDirectoryScoped();

const fileIn = (root: string, name: string) => join(root, "accounts", ACCOUNT, name);

it.live("takes everything unsent from the previous build once, and leaves its file unchanged", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    yield* launched(root, BUILD.PREVIOUS, filled);
    const before = readFileSync(fileIn(root, "local.sqlite"));

    expect(yield* launched(root, BUILD.THIS, keptBy)).toEqual(FILLED);
    expect(readFileSync(fileIn(root, "local.sqlite"))).toEqual(before);

    yield* launched(root, BUILD.THIS, (opened) => settled(opened, "t1"));

    expect(yield* launched(root, BUILD.THIS, keptBy)).toEqual({
      ...FILLED,
      drafts: [draft("t3")],
    });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const unsyncedOpenAsync: OpenDatabaseAsync = async (name, options, directory) => {
  const database = await nodeOpenDatabaseAsync(name, options, directory);
  await database.execAsync("PRAGMA synchronous = OFF;");

  return {
    ...database,
    execAsync: (source) =>
      database.execAsync(source.replaceAll("synchronous = NORMAL", "synchronous = OFF")),
  };
};

const killedAt = (statement: number) => {
  let ran = 0;

  const alive = () => {
    ran += 1;

    if (ran >= statement) throw new Error("the app was killed");
  };

  const openAsync: OpenDatabaseAsync = async (name, options, directory) => {
    alive();
    const database = await unsyncedOpenAsync(name, options, directory);

    return {
      ...database,
      execAsync: async (source) => {
        alive();
        await database.execAsync(source);
      },
      runAsync: async (source, params) => {
        alive();

        return database.runAsync(source, params);
      },
      getAllAsync: async (source, params) => {
        alive();

        return database.getAllAsync(source, params);
      },
    };
  };

  return { openAsync, killed: () => ran >= statement };
};

it.live("loses and repeats nothing when the app is killed at any statement of the upgrade", () =>
  Effect.gen(function* () {
    const earlier = yield* temporary;
    yield* launched(earlier, BUILD.PREVIOUS, filled);
    const wrong: unknown[] = [];
    let statement = 1;

    for (let upgraded = false; !upgraded; statement += 1) {
      const root = yield* temporary;
      cpSync(earlier, root, { recursive: true });
      const { openAsync, killed } = killedAt(statement);
      yield* Effect.exit(launched(root, BUILD.THIS, () => Effect.void, openAsync));
      upgraded = !killed();
      const kept = yield* launched(root, BUILD.THIS, keptBy, unsyncedOpenAsync);

      if (JSON.stringify(kept) !== JSON.stringify(FILLED)) wrong.push({ statement, kept });
    }

    expect(wrong).toEqual([]);
    expect(statement).toBeGreaterThan(20);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([BUILD.THIS, BUILD.ONE_FILE])(
  "an account file an earlier build left an outbox in keeps its drafts, takes the description edit as one, and drops the table (%s)",
  (build) =>
    Effect.gen(function* () {
      const root = yield* temporary;
      yield* launched(root, BUILD.ONE_FILE, filled);
      const file = fileIn(root, "account.sqlite");
      earlierOutboxLaid(file, [
        { name: "messages.send", input: { text: "On my way" } },
        {
          name: "tasks.editDescription",
          input: { taskId: "t4", edit: { description: { base: "", value: "Mine." } } },
        },
      ]);
      const older = new DatabaseSync(file);
      older.exec("DROP INDEX held_order; PRAGMA user_version = 1;");
      older.close();

      const upgraded = { ...FILLED, drafts: [...FILLED.drafts, draft("t4")] };
      expect(yield* launched(root, build, keptBy)).toEqual(upgraded);
      expect(yield* launched(root, build, keptBy)).toEqual(upgraded);

      const database = new DatabaseSync(file);
      const left = database.prepare("SELECT name FROM sqlite_master WHERE name = 'outbox'").all();
      database.close();
      expect(left).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("goes back to the previous build and forward again with nothing lost or brought back", () =>
  Effect.gen(function* () {
    const root = yield* temporary;

    const swapped = (gone: string, kept: string) => (opened: Opened) =>
      Effect.andThen(settled(opened, gone), drafted(opened, kept));

    yield* launched(root, BUILD.PREVIOUS, filled);
    yield* launched(root, BUILD.THIS, swapped("t1", "t4"));

    expect(yield* launched(root, BUILD.PREVIOUS, keptBy)).toEqual({
      ...FILLED,
      drafts: [draft("t3"), draft("t4")],
    });

    yield* launched(root, BUILD.PREVIOUS, swapped("t3", "t5"));

    expect(yield* launched(root, BUILD.THIS, keptBy)).toEqual({
      ...FILLED,
      drafts: [draft("t4"), draft("t5")],
    });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("keeps what was drafted before the app was killed without closing its file", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    const left = yield* temporary;

    yield* launched(root, BUILD.THIS, (opened) =>
      Effect.andThen(
        filled(opened),
        Effect.sync(() => cpSync(root, left, { recursive: true })),
      ),
    );

    expect(readdirSync(join(left, "accounts", ACCOUNT))).toContain("account.sqlite-wal");
    expect(yield* launched(left, BUILD.THIS, keptBy)).toEqual(FILLED);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const recording = () => {
  const statements = new Set<string>();
  let connections = 0;

  const openAsync: OpenDatabaseAsync = async (name, options, directory) => {
    const database = await nodeOpenDatabaseAsync(name, options, directory);
    connections += 1;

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
      closeAsync: async () => {
        connections -= 1;
        await database.closeAsync();
      },
    };
  };

  return { openAsync, statements, connections: () => connections };
};

it.live("opens one account's file once, however many ask for it at a time", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    const { openAsync, connections } = recording();
    const backend = yield* backendOf(root, BUILD.THIS, openAsync);
    const open = backend.open(ACCOUNT);

    yield* Effect.scoped(
      Effect.gen(function* () {
        const [first] = yield* Effect.all([open, open], { concurrency: "unbounded" });

        const added = yield* Effect.scoped(
          Effect.gen(function* () {
            const other = yield* open;

            yield* Effect.all([drafted(first, "t1"), drafted(other, "t2")], {
              concurrency: "unbounded",
            });

            return connections();
          }),
        );

        expect({ added, still: connections() }).toEqual({ added: 2, still: 2 });
        expect(yield* (yield* draftsOf(first)).restored).toEqual([draft("t1"), draft("t2")]);
      }),
    );

    expect(connections()).toBe(0);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live("another account neither reads nor changes what one account left unsent", () =>
  Effect.gen(function* () {
    const root = yield* temporary;
    const backend = yield* backendOf(root, BUILD.THIS);
    const mine = yield* backend.open(ACCOUNT);
    yield* filled(mine);

    const theirs = yield* backend.open("account-2");
    const read = yield* keptBy(theirs);
    yield* drafted(theirs, "t1");
    yield* settled(theirs, "t3");

    expect(read).toEqual({ drafts: [], list: undefined });
    expect(yield* keptBy(mine)).toEqual(FILLED);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const UNSENT_TABLES = /\b(?:draft|cursor)\b/u;

const isSlow = (step: string) =>
  (step.startsWith("SCAN") && !/^SCAN \(subquery-\d+\)$/u.test(step)) ||
  step.includes("USE TEMP B-TREE");

it.live(
  "no statement the drafts and cursors run scans a table or sorts in a temporary B-tree",
  () =>
    Effect.gen(function* () {
      const root = yield* temporary;
      const { openAsync, statements } = recording();

      yield* launched(
        root,
        BUILD.THIS,
        (opened) =>
          Effect.gen(function* () {
            statements.clear();
            yield* filled(opened);
            yield* settled(opened, "t4");
            yield* keptBy(opened);
            yield* opened.rows.held?.(LIST) ?? Effect.void;
          }),
        openAsync,
      );

      const database = new DatabaseSync(fileIn(root, "account.sqlite"));

      const plans = [...statements].flatMap((sql) => {
        if (!UNSENT_TABLES.test(sql)) return [];
        const steps = database.prepare(`EXPLAIN QUERY PLAN ${sql}`).all();

        return [{ sql, steps: steps.map(({ detail }) => String(detail)) }];
      });

      database.close();

      const verbs = ["draft", "cursor"].map((table) => [
        table,
        plans.filter(({ sql }) => new RegExp(`\\b(?:FROM|INTO|UPDATE) ${table}\\b`, "u").test(sql))
          .length,
      ]);

      expect(Object.fromEntries(verbs)).toEqual({ draft: 3, cursor: 3 });
      expect(plans.filter(({ steps }) => steps.some(isSlow))).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
);
