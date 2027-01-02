import { mkdirSync } from "node:fs";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import { SqliteReports } from "@repo/host/storage-telemetry";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer } from "effect";
import { expect } from "vitest";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";
import { sqliteReporting } from "./sqlite-reports.js";
import { timedOpen, timedOpenAsync } from "./sqlite-timing.js";

const ACCOUNT = "account-private";

const SECRET = "words a member wrote";

type Sentry = Parameters<typeof sqliteReporting>[0];

function recorded() {
  const breadcrumbs: Parameters<Sentry["addBreadcrumb"]>[0][] = [];
  const captured: { readonly error: unknown; readonly hint: unknown }[] = [];

  const reporting = sqliteReporting({
    addBreadcrumb: (breadcrumb) => void breadcrumbs.push(breadcrumb),
    captureException: (error, hint) => {
      captured.push({ error, hint });

      return "event";
    },
  });

  const told = { slow: () => undefined, busy: () => undefined, disk: reporting.disk };

  const sent = () =>
    JSON.stringify({
      breadcrumbs,
      captured: captured.map(({ error, hint }) => [
        String(error),
        error instanceof Error ? error.cause : undefined,
        hint,
      ]),
    });

  return { breadcrumbs, captured, reporting, told, sent };
}

const migrationCrumb = (message: string) => ({
  category: "sqlite.migration",
  level: "info",
  message,
  data: { duration_ms: expect.any(Number) },
});

const openedWith = (
  heard: ReturnType<typeof recorded>,
  root: string,
  openDatabaseAsync = nodeOpenDatabaseAsync,
) =>
  Effect.flatMap(sqliteBackend(root), (backend) => backend.open(ACCOUNT)).pipe(
    Effect.flatMap(({ collections }) => collections),
    Effect.provide(
      Layer.mergeAll(
        NodeFileSystem.layer,
        NodePath.layer,
        Layer.succeed(SqliteReports, heard.reporting),
        Layer.succeed(
          LocalDatabaseDriver,
          expoSqliteDriver(nodeOpenDatabase, timedOpenAsync(openDatabaseAsync, heard.told)),
        ),
      ),
    ),
  );

const full: typeof nodeOpenDatabaseAsync = async (...place) => {
  const database = await nodeOpenDatabaseAsync(...place);

  return {
    ...database,
    execAsync: async (sql) => {
      if (sql.startsWith("BEGIN")) throw new Error(`database or disk is full: ${SECRET}`);
      await database.execAsync(sql);
    },
  };
};

const rooted = temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));

it.live("keeps a migration's time as a breadcrumb and captures nothing", () =>
  Effect.gen(function* () {
    const heard = recorded();
    yield* openedWith(heard, yield* rooted);

    expect(heard.breadcrumbs).toEqual([
      migrationCrumb("account tables"),
      migrationCrumb("account synced_tables"),
      migrationCrumb("account chat_carried"),
      migrationCrumb("account inbox_carried"),
      migrationCrumb("account tasks_carried"),
      migrationCrumb("account agents_carried"),
      migrationCrumb("account task_records_carried"),
      migrationCrumb("account comment_threads_carried"),
      migrationCrumb("account pages_carried"),
      migrationCrumb("account revisions_carried"),
    ]);
    expect(heard.captured).toEqual([]);
  }).pipe(Effect.scoped),
);

it.live("captures a failed migration by its code, and never SQLite's words or the account", () =>
  Effect.gen(function* () {
    const heard = recorded();
    const root = yield* rooted;

    const exit = yield* Effect.exit(openedWith(heard, root, full));

    expect(exit._tag).toBe("Failure");
    expect(heard.captured.map(({ hint }) => hint)).toMatchObject([
      {
        captureContext: {
          level: "error",
          tags: { sqlite_error_code: "SQLITE_FULL", sqlite_statement: "begin" },
        },
      },
      {
        captureContext: {
          level: "error",
          tags: {
            sqlite_error_code: "SQLITE_FULL",
            sqlite_store: "account",
            sqlite_migration: "tables",
          },
        },
      },
    ]);

    for (const secret of [SECRET, ACCOUNT, root]) expect(heard.sent()).not.toContain(secret);
  }).pipe(Effect.scoped),
);

it.effect("captures each disk error once a launch, and leaves a refused query alone", () =>
  Effect.gen(function* () {
    const heard = recorded();
    const root = yield* rooted;
    mkdirSync(`${root}/folder.sqlite`);
    const open = timedOpen(nodeOpenDatabase, heard.told);

    expect(() => open("folder.sqlite", undefined, root)).toThrow("unable to open database file");

    const database = timedOpen(
      (...place) => ({
        ...nodeOpenDatabase(...place),
        runSync: () => {
          throw new Error("Error code 11: database disk image is malformed");
        },
      }),
      heard.told,
    )("a.sqlite", undefined, root);

    for (const _ of [1, 2])
      expect(() => database.runSync("DELETE FROM tasks WHERE id = ?", [SECRET])).toThrow();
    expect(() => database.getAllSync("SELECT id FROM missing", [])).toThrow("no such table");
    database.closeSync();

    expect(heard.captured.map(({ error }) => String(error))).toEqual([
      "Error: SQLite failed: SQLITE_CANTOPEN",
      "Error: SQLite failed: SQLITE_CORRUPT",
    ]);
    expect(heard.sent()).not.toContain(SECRET);
    expect(heard.sent()).not.toContain(root);
  }).pipe(Effect.scoped),
);

it("keeps an eviction's counts as a breadcrumb", () => {
  const heard = recorded();
  heard.reporting.evicted({ evictedKinds: 2, fileBytes: 4096 });

  expect(heard.breadcrumbs).toEqual([
    {
      category: "sqlite.eviction",
      level: "info",
      message: "The kept collections were over their budget",
      data: { evicted_kinds: 2, file_bytes: 4096 },
    },
  ]);
  expect(heard.captured).toEqual([]);
});
