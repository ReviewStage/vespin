import { Layer } from "effect";
import {
  type LocalDatabaseConnection,
  LocalDatabaseDriver,
  type LocalDatabaseDriverSeam,
} from "../local-database.js";

function nodeSqlite(): typeof import("node:sqlite") {
  const sqlite = process.getBuiltinModule("node:sqlite");

  if (sqlite === undefined) throw new Error("this Node has no node:sqlite");

  return sqlite;
}

function open(file: string): LocalDatabaseConnection {
  const database = new (nodeSqlite().DatabaseSync)(file);

  return {
    exec: (sql) => database.exec(sql),
    prepare: (sql) => {
      const statement = database.prepare(sql);

      return {
        run: (...parameters) => {
          statement.run(...parameters);
        },
        all: (...parameters) => statement.all(...parameters),
      };
    },
    close: () => database.close(),
  };
}

const nodeSqliteDriver: LocalDatabaseDriverSeam = { open };

export const nodeSqliteDriverLayer = Layer.succeed(LocalDatabaseDriver, nodeSqliteDriver);
