import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { nodeSqlitePrimitives } from "./index.js";

const INSERTED = "INSERT INTO kept (id, text) VALUES (?, ?)";

const READ = "SELECT * FROM kept WHERE id = ?";

afterEach(() => {
  vi.restoreAllMocks();
});

it("prepares a repeated read or write once, and answers each call by its own parameters", async () => {
  const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
  const primitives = nodeSqlitePrimitives(":memory:");
  await primitives.exec("CREATE TABLE kept (id INTEGER PRIMARY KEY, text TEXT)");

  await primitives.run(INSERTED, [1, "one"]);
  await primitives.run(INSERTED, [2, "two"]);

  expect([await primitives.all(READ, [1]), await primitives.all(READ, [2])]).toEqual([
    [{ id: 1, text: "one" }],
    [{ id: 2, text: "two" }],
  ]);
  expect(prepare.mock.calls).toEqual([[INSERTED], [READ]]);

  await primitives.exec("ALTER TABLE kept ADD COLUMN seen INTEGER DEFAULT 0");
  expect(await primitives.all(READ, [1])).toEqual([{ id: 1, text: "one", seen: 0 }]);

  await primitives.close();
});

it("keeps a bounded number of statements, dropping the least recently used", async () => {
  const primitives = nodeSqlitePrimitives(":memory:");
  await primitives.all("SELECT 'first'", []);

  for (let n = 0; n < 1_000; n += 1) await primitives.all(`SELECT ${n}`, []);

  const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
  await primitives.all("SELECT 999", []);
  await primitives.all("SELECT 'first'", []);
  expect(prepare.mock.calls).toEqual([["SELECT 'first'"]]);

  await primitives.close();
});

it("closes with statements kept, and refuses a kept statement afterwards", async () => {
  const primitives = nodeSqlitePrimitives(":memory:");
  await primitives.all("SELECT 1", []);
  await primitives.close();

  await expect(primitives.all("SELECT 1", [])).rejects.toThrow("database is not open");
});
