import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from "node:sqlite";
import {
  createSQLiteCorePersistenceAdapter,
  persistedCollectionOptions,
  SingleProcessCoordinator,
  type SQLiteDriver,
} from "@tanstack/db-sqlite-persistence-core";
import type { StoredKind } from "../entity-pool.js";
import type { KeepCollection } from "../synced-collection.js";

function bound(params: readonly unknown[]): SQLInputValue[] {
  // SAFETY: the persistence binds SQLite's own values alone, text, numbers, null, and blobs, each of which `node:sqlite` takes.
  return params as SQLInputValue[];
}

function nodeDriver(database: DatabaseSync, stepMs: number | undefined): SQLiteDriver {
  let queue: Promise<unknown> = Promise.resolve();
  let savepoints = 0;

  const inTurn = <T>(step: () => Promise<T> | T): Promise<T> => {
    const turn =
      stepMs === undefined
        ? step
        : () => new Promise((resolve) => setTimeout(resolve, stepMs)).then(step);

    const next = queue.then(turn, turn);
    queue = next.catch(() => undefined);

    return next;
  };

  const direct: SQLiteDriver = {
    exec: async (sql) => {
      database.exec(sql);
    },
    // SAFETY: each statement the persistence reads names the columns of the row type it asks for, which is what a row of `node:sqlite` holds.
    query: (async (sql: string, params: readonly unknown[] = []) =>
      database.prepare(sql).all(...bound(params))) as SQLiteDriver["query"],
    run: async (sql, params = []) => {
      database.prepare(sql).run(...bound(params));
    },
    transaction: async (fn) => {
      savepoints += 1;
      const name = `sp_${savepoints}`;
      database.exec(`SAVEPOINT ${name}`);

      try {
        const result = await fn(direct);
        database.exec(`RELEASE SAVEPOINT ${name}`);

        return result;
      } catch (cause) {
        database.exec(`ROLLBACK TO SAVEPOINT ${name}`);
        database.exec(`RELEASE SAVEPOINT ${name}`);
        throw cause;
      }
    },
  };

  return {
    exec: (sql) => inTurn(() => direct.exec(sql)),
    query: (sql, params) => inTurn(() => direct.query(sql, params)),
    run: (sql, params) => inTurn(() => direct.run(sql, params)),
    transaction: (fn) =>
      inTurn(async () => {
        database.exec("BEGIN IMMEDIATE");

        try {
          const result = await fn(direct);
          database.exec("COMMIT");

          return result;
        } catch (cause) {
          database.exec("ROLLBACK");
          throw cause;
        }
      }),
  };
}

export interface NodeKeptCollections {
  readonly keep: (stored: StoredKind) => KeepCollection;
  readonly readNow: (sql: string, params: readonly unknown[]) => Record<string, SQLOutputValue>[];
  readonly close: () => Promise<void>;
  readonly generations: ReturnType<typeof createSQLiteCorePersistenceAdapter>;
}

export function nodeKeptCollections(file: string, stepMs?: number): NodeKeptCollections {
  const database = new DatabaseSync(file);
  database.exec("PRAGMA journal_mode = WAL");
  database.exec("PRAGMA synchronous = NORMAL");

  const reader = new DatabaseSync(file);
  reader.exec("PRAGMA query_only = ON");

  const driver = nodeDriver(database, stepMs);
  const coordinator = new SingleProcessCoordinator();

  return {
    keep: (stored) => (config) =>
      persistedCollectionOptions({
        ...config,
        id: stored.name,
        persistence: {
          adapter: createSQLiteCorePersistenceAdapter({ driver, schemaVersion: stored.version }),
          coordinator,
        },
        syncMode: "on-demand",
      }),
    readNow: (sql, params) => reader.prepare(sql).all(...bound(params)),
    close: async () => {
      reader.close();
      database.close();
    },
    generations: createSQLiteCorePersistenceAdapter({ driver }),
  };
}
