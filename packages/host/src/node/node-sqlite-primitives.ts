import type { StatementSync } from "node:sqlite";
import { LRUCache } from "lru-cache";
import type { SqlitePrimitives, SqliteRow } from "../kept-sqlite.js";
import type { StorageTelemetry } from "../storage-telemetry.js";

const PREPARED_STATEMENTS_KEPT = 100;

function readAs(rows: readonly unknown[]): readonly SqliteRow[] {
  // SAFETY: the kept collections' tables hold text, integers in a double's safe range, and null, which `node:sqlite` reads as text, numbers, and null.
  return rows as readonly SqliteRow[];
}

export function nodeSqlite(): typeof import("node:sqlite") {
  const sqlite = process.getBuiltinModule("node:sqlite");

  if (sqlite === undefined) throw new Error("this Node has no node:sqlite");

  return sqlite;
}

export function nodeSqlitePrimitives(file: string, telemetry?: StorageTelemetry): SqlitePrimitives {
  const database = new (nodeSqlite().DatabaseSync)(file);

  const statements = new LRUCache<string, StatementSync>({
    max: PREPARED_STATEMENTS_KEPT,
    memoMethod: (sql) => database.prepare(sql),
  });

  const call = <T>(sql: string, step: () => T): T => {
    const started = performance.now();

    try {
      return step();
    } finally {
      telemetry?.queried(sql, performance.now() - started);
    }
  };

  return {
    telemetry,
    exec: async (sql) => {
      call(sql, () => database.exec(sql));
    },
    all: async (sql, params) => readAs(call(sql, () => statements.memo(sql).all(...params))),
    run: async (sql, params) => {
      call(sql, () => statements.memo(sql).run(...params));
    },
    close: async () => {
      statements.clear();
      database.close();
    },
  };
}
