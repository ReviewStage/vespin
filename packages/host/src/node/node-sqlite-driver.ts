import { Layer } from "effect";
import { DESKTOP_COLLECTIONS_BUDGET_BYTES, keptCollectionsOver } from "../kept-sqlite.js";
import {
  type LocalDatabaseConnection,
  LocalDatabaseDriver,
  type LocalDatabaseDriverSeam,
} from "../local-database.js";
import { nodeSqlite, nodeSqlitePrimitives } from "./node-sqlite-primitives.js";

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

const nodeSqliteDriver: LocalDatabaseDriverSeam = {
  open,
  collections: {
    open: (file) =>
      keptCollectionsOver(nodeSqlitePrimitives(file), DESKTOP_COLLECTIONS_BUDGET_BYTES),
    stores: () => false,
  },
};

export const nodeSqliteDriverLayer = Layer.succeed(LocalDatabaseDriver, nodeSqliteDriver);
