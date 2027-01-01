import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Array as Arr, Predicate } from "effect";
import type { SQLiteBindParams, SQLiteBindValue } from "expo-sqlite";
import type { expoSqliteDriver } from "./expo-sqlite-driver.js";

function nodeValues(params: readonly SQLiteBindValue[]): SQLInputValue[] {
  // SAFETY: the driver binds the shared code's values, never a boolean, which `expo-sqlite` takes and `node:sqlite` refuses.
  return params as SQLInputValue[];
}

export const nodeOpenDatabase: Parameters<typeof expoSqliteDriver>[0] = (
  name,
  _options,
  directory,
) => {
  const database = new DatabaseSync(`${directory}/${name}`);

  return {
    execSync: (source) => database.exec(source),
    runSync: (source, params) => {
      database.prepare(source).run(...nodeValues(params));
    },
    getAllSync: (source, params) => database.prepare(source).all(...nodeValues(params)),
    getAllAsync: async <Row>(source: string, params: SQLiteBindValue[]) =>
      // SAFETY: each statement the shared code reads names the columns of the row type it asks for.
      database.prepare(source).all(...nodeValues(params)) as Row[],
    closeSync: () => database.close(),
  };
};

function listed(params: SQLiteBindParams): readonly SQLiteBindValue[] {
  const values = Arr.isArray(params) ? params : Object.values(params);

  return values.map((value) => (Predicate.isBoolean(value) ? Number(value) : value));
}

function nodeAsyncConnection(file: string) {
  const database = new DatabaseSync(file);

  return {
    execAsync: async (source: string) => {
      database.exec(source);
    },
    getAllAsync: async <T>(source: string, params: SQLiteBindParams = []) =>
      // SAFETY: each statement TanStack's persistence reads names the columns of the row type it asks for.
      database.prepare(source).all(...nodeValues(listed(params))) as T[],
    runAsync: async (source: string, params: SQLiteBindParams = []) => {
      const ran = database.prepare(source).run(...nodeValues(listed(params)));

      return { lastInsertRowId: Number(ran.lastInsertRowid), changes: Number(ran.changes) };
    },
    getAllSync: (source: string, params: SQLiteBindParams) =>
      database.prepare(source).all(...nodeValues(listed(params))),
    closeAsync: async () => database.close(),
  };
}

export const nodeOpenDatabaseAsync: Parameters<typeof expoSqliteDriver>[1] = async (
  name,
  _options,
  directory,
) => {
  const file = `${directory}/${name}`;

  return nodeAsyncConnection(file);
};
