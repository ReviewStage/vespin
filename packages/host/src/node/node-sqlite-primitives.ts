import type { StatementSync } from "node:sqlite";
import { LRUCache } from "lru-cache";
import type { SqlitePrimitives, SqliteRow } from "../kept-sqlite.js";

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

export function nodeSqlitePrimitives(
  file: string,
  timed: (milliseconds: number) => void = () => undefined,
): SqlitePrimitives {
  const database = new (nodeSqlite().DatabaseSync)(file);

  const statements = new LRUCache<string, StatementSync>({
    max: PREPARED_STATEMENTS_KEPT,
    memoMethod: (sql) => database.prepare(sql),
  });

  const call = <T>(step: () => T): T => {
    const started = performance.now();

    try {
      return step();
    } finally {
      timed(performance.now() - started);
    }
  };

  return {
    exec: async (sql) => {
      call(() => database.exec(sql));
    },
    all: async (sql, params) => readAs(call(() => statements.memo(sql).all(...params))),
    run: async (sql, params) => {
      call(() => statements.memo(sql).run(...params));
    },
    close: async () => {
      statements.clear();
      call(() => database.close());
    },
  };
}
