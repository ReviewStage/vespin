// node-sqlite-stand-in.ts -- `expo-sqlite`'s synchronous open as its native side answers it, each call run on `node:sqlite`, for the tests that open the account's local database in Node.

import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SQLiteBindValue } from "expo-sqlite";
import type { expoSqliteDriver } from "./expo-sqlite-driver.js";

/** The values the driver binds, as `node:sqlite` takes them. */
export function nodeValues(params: readonly SQLiteBindValue[]): SQLInputValue[] {
  // SAFETY: the driver binds the shared code's values, never a boolean, which `expo-sqlite` takes and `node:sqlite` refuses.
  return params as SQLInputValue[];
}

/** `expo-sqlite`'s `openDatabaseSync` as its native side answers it: the file `name` in `directory`, each call run on `node:sqlite`. */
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
    closeSync: () => database.close(),
  };
};
