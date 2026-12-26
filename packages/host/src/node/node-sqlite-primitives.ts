import type { SqlitePrimitives, SqliteRow } from "../kept-sqlite.js";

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
    all: async (sql, params) => readAs(call(() => database.prepare(sql).all(...params))),
    run: async (sql, params) => {
      call(() => database.prepare(sql).run(...params));
    },
    close: async () => {
      call(() => database.close());
    },
  };
}
