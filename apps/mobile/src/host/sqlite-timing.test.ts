import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";
import { type SqliteTiming, timedOpen, timedOpenAsync } from "./sqlite-timing.js";

let heard = told();

beforeEach(() => {
  heard = told();
  vi.useFakeTimers({ toFake: ["performance"] });
});

afterEach(() => {
  vi.useRealTimers();
});

function told() {
  const slow: SqliteTiming[] = [];
  const busy: SqliteTiming[] = [];
  const disk: SqliteTiming[] = [];

  return {
    slow,
    busy,
    disk,
    to: {
      slow: (timing: SqliteTiming) => slow.push(timing),
      busy: (timing: SqliteTiming) => busy.push(timing),
      disk: (timing: SqliteTiming) => disk.push(timing),
    },
  };
}

const taking = (ms: number) =>
  timedOpenAsync(async (...place) => {
    const database = await nodeOpenDatabaseAsync(...place);

    return {
      ...database,
      getAllAsync: async (sql, params) => {
        vi.advanceTimersByTime(ms);

        return database.getAllAsync(sql, params);
      },
    };
  }, heard.to);

it.effect("tells a query over 50 ms by its operation and table, never its values", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();

    yield* Effect.promise(async () => {
      const quick = await taking(50)("a.sqlite", undefined, root);
      await quick.execAsync(
        `CREATE TABLE tasks (id TEXT); CREATE TABLE "c_mfrwg_1" (id TEXT); INSERT INTO tasks VALUES ('from secret')`,
      );
      await quick.getAllAsync("SELECT id FROM tasks WHERE id = ?", ["private"]);

      expect(heard.slow).toEqual([]);

      const slow = await taking(51)("a.sqlite", undefined, root);
      await slow.getAllAsync("SELECT 'from secret' AS word FROM tasks WHERE id = ?", ["private"]);
      await slow.getAllAsync(`SELECT id FROM "c_mfrwg_1"`, []);
      await expect(slow.getAllAsync("SELECT id FROM missing", [])).rejects.toThrow("missing");
      await quick.closeAsync();
      await slow.closeAsync();
    });

    const timing = { mode: "async", ms: 51, code: undefined };

    expect(heard.slow).toEqual([
      { ...timing, statement: "select tasks" },
      { ...timing, statement: "select collection" },
      { ...timing, statement: "select missing" },
    ]);
    expect(heard.busy).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("tells a statement another connection's lock refused, and still throws it", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const holder = new DatabaseSync(`${root}/a.sqlite`);
    holder.exec("CREATE TABLE tasks (id TEXT); BEGIN EXCLUSIVE");
    const database = timedOpen(nodeOpenDatabase, heard.to)("a.sqlite", undefined, root);
    database.execSync("PRAGMA busy_timeout = 0");

    expect(() => database.execSync("BEGIN IMMEDIATE")).toThrow("database is locked");

    const prepared = timedOpenAsync(async (...place) => {
      const opened = await nodeOpenDatabaseAsync(...place);

      return {
        ...opened,
        runAsync: async () => {
          vi.advanceTimersByTime(5_000);
          throw new Error("Error code 5: database is locked");
        },
      };
    }, heard.to);

    yield* Effect.promise(async () => {
      const opened = await prepared("a.sqlite", undefined, root);
      await expect(
        opened.runAsync("DELETE FROM tasks WHERE id = ?", ["private"]),
      ).rejects.toThrow();
      await opened.closeAsync();
    });

    database.closeSync();
    holder.close();

    const waited = { statement: "delete tasks", mode: "async", ms: 5_000, code: "SQLITE_BUSY" };

    expect(heard.busy).toEqual([
      { statement: "begin", mode: "sync", ms: 0, code: "SQLITE_BUSY" },
      waited,
    ]);
    expect(heard.slow).toEqual([waited]);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);
