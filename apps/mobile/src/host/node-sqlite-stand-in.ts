import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SQLiteBindValue } from "expo-sqlite";
import type { expoSqliteDriver } from "./expo-sqlite-driver.js";

export function nodeValues(params: readonly SQLiteBindValue[]): SQLInputValue[] {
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
