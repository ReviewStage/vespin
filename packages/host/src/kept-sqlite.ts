import {
  createSQLiteCorePersistenceAdapter,
  type PersistenceAdapter,
  persistedCollectionOptions,
  SingleProcessCoordinator,
  type SQLiteDriver,
} from "@tanstack/db-sqlite-persistence-core";
import type { KeptCollectionsDatabase } from "./local-database.js";

export const DESKTOP_COLLECTIONS_BUDGET_BYTES = 512 * 1024 * 1024;

export const DESKTOP_HELD_ROWS = 40_000;

const OPENED_TABLE = `
CREATE TABLE IF NOT EXISTS kind_opened (
  name TEXT PRIMARY KEY,
  at INTEGER NOT NULL
) WITHOUT ROWID;
`;

const KIND_OPENED = `
INSERT OR REPLACE INTO kind_opened (name, at)
VALUES (?, (SELECT COALESCE(MAX(at), 0) + 1 FROM kind_opened))
`;

export type SqliteValue = null | number | string;

export type SqliteRow = Readonly<Record<string, SqliteValue>>;

export interface SqlitePrimitives {
  readonly exec: (sql: string) => Promise<void>;
  readonly all: (sql: string, params: readonly SqliteValue[]) => Promise<readonly SqliteRow[]>;
  readonly run: (sql: string, params: readonly SqliteValue[]) => Promise<void>;
  readonly close: () => Promise<void>;
}

interface SizeRow {
  readonly page_count?: number;
  readonly freelist_count?: number;
  readonly page_size?: number;
}

interface OpenedRow {
  readonly name: string;
}

type Generations = Pick<
  PersistenceAdapter,
  "claimCacheGeneration" | "rotateCacheGeneration" | "releaseCacheGenerationClaim"
>;

function bound(params: readonly unknown[]): readonly SqliteValue[] {
  // SAFETY: the persistence binds text, numbers, and null alone, its rows and metadata being JSON text.
  return params as readonly SqliteValue[];
}

function requeued(opening: Set<string>, recorded: readonly string[]): void {
  const newer = [...opening];
  opening.clear();

  for (const name of [...recorded, ...newer]) {
    opening.delete(name);
    opening.add(name);
  }
}

function queuedSqliteDriver(primitives: SqlitePrimitives, opening: Set<string>): SQLiteDriver {
  let queue: Promise<unknown> = Promise.resolve();
  let savepoints = 0;

  const inTurn = <T>(step: () => Promise<T> | T): Promise<T> => {
    const next = queue.then(step, step);
    queue = next.catch(() => undefined);

    return next;
  };

  const direct: SQLiteDriver = {
    exec: (sql) => primitives.exec(sql),
    // SAFETY: each statement the persistence reads names the columns of the row type it asks for, which is what a row SQLite answers holds.
    query: ((sql: string, params: readonly unknown[] = []) =>
      primitives.all(sql, bound(params))) as SQLiteDriver["query"],
    run: (sql, params = []) => primitives.run(sql, bound(params)),
    transaction: async (fn) => {
      savepoints += 1;
      const name = `sp_${savepoints}`;
      await primitives.exec(`SAVEPOINT ${name}`);

      try {
        const result = await fn(direct);
        await primitives.exec(`RELEASE SAVEPOINT ${name}`);

        return result;
      } catch (cause) {
        await primitives.exec(`ROLLBACK TO SAVEPOINT ${name}`);
        await primitives.exec(`RELEASE SAVEPOINT ${name}`);
        throw cause;
      }
    },
  };

  return {
    exec: (sql) => inTurn(() => direct.exec(sql)),
    query: (sql, params) => inTurn(() => direct.query(sql, params)),
    run: (sql, params) => inTurn(() => direct.run(sql, params)),
    readTransaction: (fn) =>
      inTurn(async () => {
        await primitives.exec("BEGIN");

        try {
          const result = await fn(direct);
          await primitives.exec("COMMIT");

          return result;
        } catch (cause) {
          await primitives.exec("ROLLBACK");
          throw cause;
        }
      }),
    transaction: (fn) =>
      inTurn(async () => {
        await primitives.exec("BEGIN IMMEDIATE");
        const recorded = [...opening];
        opening.clear();

        try {
          for (const name of recorded) await primitives.run(KIND_OPENED, [name]);
          const result = await fn(direct);
          await primitives.exec("COMMIT");

          return result;
        } catch (cause) {
          requeued(opening, recorded);
          await primitives.exec("ROLLBACK");
          throw cause;
        }
      }),
  };
}

async function usedBytes(driver: SQLiteDriver): Promise<number> {
  const [pages] = await driver.query<SizeRow>("PRAGMA page_count");
  const [free] = await driver.query<SizeRow>("PRAGMA freelist_count");
  const [size] = await driver.query<SizeRow>("PRAGMA page_size");

  return ((pages?.page_count ?? 0) - (free?.freelist_count ?? 0)) * (size?.page_size ?? 0);
}

async function dropped(generations: Generations, name: string): Promise<void> {
  const claim = await generations.claimCacheGeneration?.(name);

  if (claim === undefined) return;
  const rotated = await generations.rotateCacheGeneration?.(name, claim.claimId);

  if (rotated !== undefined) await generations.releaseCacheGenerationClaim?.(rotated.claimId);
}

async function evictedOverBudget(
  driver: SQLiteDriver,
  generations: Generations,
  budgetBytes: number,
): Promise<void> {
  const oldestFirst = await driver.query<OpenedRow>("SELECT name FROM kind_opened ORDER BY at");
  let evicted = false;

  for (const { name } of oldestFirst) {
    if ((await usedBytes(driver)) <= budgetBytes) break;
    await dropped(generations, name);
    await driver.run("DELETE FROM kind_opened WHERE name = ?", [name]);
    evicted = true;
  }

  if (!evicted) return;
  await driver.exec("PRAGMA incremental_vacuum");
  await driver.exec("PRAGMA wal_checkpoint(TRUNCATE)");
}

async function prepared(
  driver: SQLiteDriver,
  generations: Generations,
  sizes: KeptSqliteSizes,
): Promise<void> {
  if (sizes.pageBytes !== undefined) await driver.exec(`PRAGMA page_size = ${sizes.pageBytes}`);
  await driver.exec("PRAGMA auto_vacuum = INCREMENTAL");
  await driver.exec("PRAGMA journal_mode = WAL");
  await driver.exec("PRAGMA synchronous = NORMAL");
  await driver.exec(OPENED_TABLE);
  await evictedOverBudget(driver, generations, sizes.budgetBytes);
}

export interface KeptSqliteSizes {
  readonly budgetBytes: number;
  readonly pageBytes?: number;
}

export interface KeptSqliteStore {
  readonly adapter: PersistenceAdapter;
  readonly opened: (name: string) => Promise<void>;
  readonly close: () => Promise<void>;
  readonly words?: (file: string) => Promise<SqlitePrimitives>;
}

export async function keptSqliteStore(
  primitives: SqlitePrimitives,
  sizes: KeptSqliteSizes,
): Promise<KeptSqliteStore> {
  const opening = new Set<string>();
  const driver = queuedSqliteDriver(primitives, opening);
  const adapter = createSQLiteCorePersistenceAdapter({ driver });

  await prepared(driver, adapter, sizes).catch(async (cause: unknown) => {
    await primitives.close();
    throw cause;
  });

  return {
    adapter,
    opened: (name) => {
      opening.delete(name);
      opening.add(name);

      return Promise.resolve();
    },
    close: () =>
      driver
        .exec("PRAGMA optimize")
        .finally(() =>
          opening.size === 0 ? undefined : driver.transaction(() => Promise.resolve()),
        )
        .then(primitives.close, primitives.close),
  };
}

export function keptCollectionsOver(store: KeptSqliteStore): KeptCollectionsDatabase {
  const persistence = { adapter: store.adapter, coordinator: new SingleProcessCoordinator() };

  return {
    keep: (stored) => (config) => {
      store.opened(stored.name).catch(() => undefined);

      return persistedCollectionOptions({
        ...config,
        id: stored.name,
        schemaVersion: stored.version,
        persistence,
        syncMode: "on-demand",
      });
    },
    close: store.close,
    generations: store.adapter,
    words: store.words,
  };
}
