import { HELD_MARK, type KeepCollection, type StoredKind } from "@repo/sync";
import {
  createSQLiteCorePersistenceAdapter,
  DEFAULT_APPLIED_TX_PRUNE_MAX_ROWS,
  type PersistenceAdapter,
  persistedCollectionOptions,
  SingleProcessCoordinator,
  type SQLiteDriver,
} from "@tanstack/db-sqlite-persistence-core";
import { type CacheGenerations, generationDropped } from "./cache-generations.js";
import type { KeptCollectionsDatabase, KeptStoreSize } from "./local-database.js";
import {
  CHECKPOINT_OUTCOME,
  type KeptFileSizes,
  type KeptFilesMeasured,
  SQLITE_TURN,
  type SqliteTurn,
  type StorageTelemetry,
  timed,
  type WalCheckpoint,
} from "./storage-telemetry.js";

export type { PersistenceAdapter } from "@tanstack/db-sqlite-persistence-core";

const MEBIBYTE = 1024 * 1024;

const BUSIEST_ACCOUNT_KEPT_BYTES = 103 * MEBIBYTE;

const BUSIEST_ACCOUNTS_KEPT = 4;

const PHONE_AND_TAB_CAP_BYTES = 256 * MEBIBYTE;

export const DESKTOP_COLLECTIONS_BUDGET_BYTES = BUSIEST_ACCOUNTS_KEPT * BUSIEST_ACCOUNT_KEPT_BYTES;

export const IOS_COLLECTIONS_BUDGET_BYTES = Math.min(
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  PHONE_AND_TAB_CAP_BYTES,
);

export const WEB_COLLECTIONS_BUDGET_BYTES = IOS_COLLECTIONS_BUDGET_BYTES;

export const DESKTOP_HELD_ROWS = 40_000;

export const GENERATIONS_VERSION = 1;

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

const CARRIED_KIND = `
SELECT registry.collection_id AS id
FROM cache_generation AS generation
JOIN collection_registry AS registry ON registry.collection_id = generation.physical_id
WHERE generation.logical_id = ? AND generation.retired = 0
  AND registry.schema_version >= ? AND registry.schema_version < ?
`;

export type SqliteValue = null | number | string;

export type SqliteRow = Readonly<Record<string, SqliteValue>>;

export interface SqlitePrimitives {
  readonly telemetry?: StorageTelemetry | undefined;
  readonly exec: (sql: string) => Promise<void>;
  readonly all: (sql: string, params: readonly SqliteValue[]) => Promise<readonly SqliteRow[]>;
  readonly run: (sql: string, params: readonly SqliteValue[]) => Promise<void>;
  readonly close: () => Promise<void>;
  readonly held?: <A>(step: (primitives: SqlitePrimitives) => Promise<A>) => Promise<A>;
}

interface SizeRow {
  readonly page_count?: number;
  readonly freelist_count?: number;
  readonly page_size?: number;
  readonly auto_vacuum?: number;
}

const AUTO_VACUUM_INCREMENTAL = 2;

const SHRINK_STEP_BYTES = 256 * 1024;

interface OpenedRow {
  readonly name: string;
}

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

async function undoneUnlessSqliteDid(held: SqlitePrimitives, undo: string): Promise<void> {
  await held.exec(undo).catch(() => undefined);
}

interface QueuedSqliteDriver extends SQLiteDriver {
  readonly filesMeasured: (sized: () => KeptFileSizes) => Promise<KeptFilesMeasured>;
}

interface CheckpointRow {
  readonly busy?: number;
  readonly log?: number;
  readonly checkpointed?: number;
}

async function walCheckpointed(held: SqlitePrimitives): Promise<WalCheckpoint> {
  let milliseconds = 0;

  try {
    const [row]: readonly CheckpointRow[] = await timed(
      () => held.all("PRAGMA wal_checkpoint(PASSIVE)", []),
      (timing) => {
        milliseconds = timing.milliseconds;
      },
    );

    const whole = row?.busy === 0 && row.checkpointed === row.log;

    return {
      milliseconds,
      outcome: whole ? CHECKPOINT_OUTCOME.COMPLETE : CHECKPOINT_OUTCOME.PARTIAL,
    };
  } catch {
    return { milliseconds, outcome: CHECKPOINT_OUTCOME.FAILED };
  }
}

function queuedSqliteDriver(
  primitives: SqlitePrimitives,
  opening: Set<string>,
): QueuedSqliteDriver {
  let queue: Promise<unknown> = Promise.resolve();
  let savepoints = 0;
  const holding = primitives.held ?? ((step) => step(primitives));

  const { telemetry } = primitives;

  const inTurn = <T>(
    operation: SqliteTurn,
    step: (held: SqlitePrimitives) => Promise<T>,
  ): Promise<T> => {
    const asked = performance.now();

    const turn = () =>
      holding((held) => {
        telemetry?.queueWaited(operation, performance.now() - asked);

        return timed(
          () => step(held),
          ({ milliseconds }) => telemetry?.queueRan(operation, milliseconds),
        );
      });

    const next = queue.then(turn, turn);
    queue = next.catch(() => undefined);

    return next;
  };

  const directOver = (held: SqlitePrimitives): SQLiteDriver => {
    const direct: SQLiteDriver = {
      exec: (sql) => held.exec(sql),
      // SAFETY: each statement the persistence reads names the columns of the row type it asks for, which is what a row SQLite answers holds.
      query: ((sql: string, params: readonly unknown[] = []) =>
        held.all(sql, bound(params))) as SQLiteDriver["query"],
      run: (sql, params = []) => held.run(sql, bound(params)),
      transaction: async (fn) => {
        savepoints += 1;
        const name = `sp_${savepoints}`;
        await held.exec(`SAVEPOINT ${name}`);

        try {
          const result = await fn(direct);
          await held.exec(`RELEASE SAVEPOINT ${name}`);

          return result;
        } catch (cause) {
          await undoneUnlessSqliteDid(
            held,
            `ROLLBACK TO SAVEPOINT ${name}; RELEASE SAVEPOINT ${name}`,
          );
          throw cause;
        }
      },
    };

    return direct;
  };

  return {
    exec: (sql) => inTurn(SQLITE_TURN.EXEC, (held) => held.exec(sql)),
    query: (sql, params) =>
      inTurn(SQLITE_TURN.QUERY, (held) => directOver(held).query(sql, params)),
    filesMeasured: (sized) =>
      inTurn(SQLITE_TURN.QUERY, async (held) => ({
        ...sized(),
        checkpoint: await walCheckpointed(held),
      })),
    run: (sql, params) => inTurn(SQLITE_TURN.RUN, (held) => directOver(held).run(sql, params)),
    readTransaction: (fn) =>
      inTurn(SQLITE_TURN.READ_TRANSACTION, async (held) => {
        await held.exec("BEGIN");

        try {
          const result = await fn(directOver(held));
          await held.exec("COMMIT");

          return result;
        } catch (cause) {
          await undoneUnlessSqliteDid(held, "ROLLBACK");
          throw cause;
        }
      }),
    transaction: (fn) =>
      inTurn(SQLITE_TURN.TRANSACTION, async (held) => {
        await held.exec("BEGIN IMMEDIATE");
        const recorded = [...opening];
        opening.clear();

        try {
          for (const name of recorded) await held.run(KIND_OPENED, [name]);
          const result = await fn(directOver(held));
          await held.exec("COMMIT");

          return result;
        } catch (cause) {
          requeued(opening, recorded);
          await undoneUnlessSqliteDid(held, "ROLLBACK");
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

async function fileBytes(driver: SQLiteDriver): Promise<number> {
  const [pages] = await driver.query<SizeRow>("PRAGMA page_count");
  const [size] = await driver.query<SizeRow>("PRAGMA page_size");

  return (pages?.page_count ?? 0) * (size?.page_size ?? 0);
}

async function shrunk(driver: SQLiteDriver, telemetry?: StorageTelemetry): Promise<void> {
  const [mode] = await driver.query<SizeRow>("PRAGMA auto_vacuum");

  if (mode?.auto_vacuum !== AUTO_VACUUM_INCREMENTAL) return;
  const [free] = await driver.query<SizeRow>("PRAGMA freelist_count");
  const [size] = await driver.query<SizeRow>("PRAGMA page_size");

  const stepPages = Math.max(
    1,
    Math.floor(SHRINK_STEP_BYTES / (size?.page_size ?? SHRINK_STEP_BYTES)),
  );

  const steps = Math.ceil((free?.freelist_count ?? 0) / stepPages);

  if (steps === 0) return;

  await timed(
    async () => {
      for (let step = 0; step < steps; step += 1) {
        await driver.exec(`PRAGMA incremental_vacuum(${stepPages})`);
      }
    },
    (timing) => telemetry?.vacuumed(timing),
  );
}

async function evictedOverBudget(
  driver: SQLiteDriver,
  generations: CacheGenerations,
  budgetBytes: number,
  inUse: ReadonlySet<string>,
): Promise<number> {
  const oldestFirst = await driver.query<OpenedRow>("SELECT name FROM kind_opened ORDER BY at");
  let evictedKinds = 0;

  for (const { name } of oldestFirst) {
    if ((await usedBytes(driver)) <= budgetBytes) break;
    const opened = () => inUse.has(name);

    if (opened() || !(await generationDropped(generations, name, opened))) continue;

    await driver.run("DELETE FROM kind_opened WHERE name = ?", [name]);
    evictedKinds += 1;
  }

  return evictedKinds;
}

async function madeFresh(driver: SQLiteDriver, sizes: KeptSqliteSizes): Promise<void> {
  if (sizes.pageBytes !== undefined) await driver.exec(`PRAGMA page_size = ${sizes.pageBytes}`);
  await driver.exec("PRAGMA auto_vacuum = INCREMENTAL");
}

async function pragmasSet(driver: SQLiteDriver, sizes: KeptSqliteSizes): Promise<void> {
  const [pages] = await driver.query<SizeRow>("PRAGMA page_count");

  if (pages?.page_count === 0) await madeFresh(driver, sizes);
  await driver.exec("PRAGMA journal_mode = WAL");
  await driver.exec("PRAGMA synchronous = NORMAL");
}

export async function databaseMade(
  primitives: SqlitePrimitives,
  sizes: KeptSqliteSizes,
): Promise<void> {
  await pragmasSet(queuedSqliteDriver(primitives, new Set()), sizes);
  await primitives.exec("PRAGMA temp_store = MEMORY");
}

export interface KeptSqliteSizes {
  readonly budgetBytes: number;
  readonly pageBytes?: number;
  readonly filesSized?: (() => KeptFileSizes) | undefined;
}

export interface KeptSqliteStore {
  readonly adapterAt: (version: number) => PersistenceAdapter;
  readonly generations: CacheGenerations;
  readonly sized?: (() => Promise<KeptStoreSize>) | undefined;
  readonly opened: (stored: StoredKind) => Promise<void>;
  readonly close: () => Promise<void>;
  readonly words?: (file: string) => Promise<SqlitePrimitives>;
}

async function carriedToVersion(
  driver: SQLiteDriver,
  name: string,
  readsFrom: number,
  version: number,
): Promise<void> {
  await driver.transaction(async (held) => {
    const made = await held.query(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'collection_registry'",
    );

    if (made.length === 0) return;

    for (const { id } of await held.query<{ readonly id: string }>(CARRIED_KIND, [
      name,
      readsFrom,
      version,
    ])) {
      await held.run("DELETE FROM collection_metadata WHERE collection_id = ? AND key <> ?", [
        id,
        HELD_MARK,
      ]);
      await held.run("UPDATE collection_registry SET schema_version = ? WHERE collection_id = ?", [
        version,
        id,
      ]);
    }
  });
}

function versionedAdapters(
  driver: SQLiteDriver,
): Pick<KeptSqliteStore, "adapterAt" | "generations"> {
  const adapters = new Map<number, ReturnType<typeof createSQLiteCorePersistenceAdapter>>();
  let settled = false;

  const adapterAt = (version: number) => {
    const standing = adapters.get(version);

    if (standing !== undefined) return standing;

    const made = createSQLiteCorePersistenceAdapter({
      driver,
      schemaVersion: version,
      appliedTxPruneMaxRows: DEFAULT_APPLIED_TX_PRUNE_MAX_ROWS,
    });

    adapters.set(version, made);

    if (settled) made.settleCacheClaims?.().catch(() => undefined);

    return made;
  };

  const named = adapterAt(GENERATIONS_VERSION);

  return {
    adapterAt,
    generations: {
      claimCacheGeneration: named.claimCacheGeneration?.bind(named),
      rotateCacheGeneration: named.rotateCacheGeneration?.bind(named),
      releaseCacheGenerationClaim: named.releaseCacheGenerationClaim?.bind(named),
      settleCacheClaims: async () => {
        settled = true;
        await Promise.all([...adapters.values()].map((adapter) => adapter.settleCacheClaims?.()));
      },
    },
  };
}

export async function keptSqliteStore(
  primitives: SqlitePrimitives,
  sizes: KeptSqliteSizes,
): Promise<KeptSqliteStore> {
  try {
    await pragmasSet(queuedSqliteDriver(primitives, new Set()), sizes);

    return await keptStoreInMade(primitives, sizes);
  } catch (cause) {
    await primitives.close();
    throw cause;
  }
}

export async function keptStoreInMade(
  primitives: SqlitePrimitives,
  sizes: KeptSqliteSizes,
): Promise<KeptSqliteStore> {
  const opening = new Set<string>();
  const inUse = new Set<string>();
  const driver = queuedSqliteDriver(primitives, opening);

  const { adapterAt, generations } = versionedAdapters(driver);

  await driver.exec(OPENED_TABLE);

  const evicting = evictedOverBudget(driver, generations, sizes.budgetBytes, inUse);
  const openingsRecorded = () => driver.transaction(() => Promise.resolve());

  evicting.catch(() => undefined);

  return {
    adapterAt,
    generations,
    sized: async () => {
      const evictedKinds = await evicting;

      if ((await fileBytes(driver)) > sizes.budgetBytes) await shrunk(driver, primitives.telemetry);

      await driver.exec("PRAGMA optimize");

      const size = { fileBytes: await fileBytes(driver), evictedKinds };

      return sizes.filesSized === undefined
        ? size
        : { ...size, files: await driver.filesMeasured(sizes.filesSized) };
    },
    opened: ({ name, version, readsFrom }) => {
      inUse.add(name);
      opening.delete(name);
      opening.add(name);

      return readsFrom === undefined
        ? Promise.resolve()
        : carriedToVersion(driver, name, readsFrom, version);
    },
    close: () =>
      evicting.then(openingsRecorded, openingsRecorded).then(primitives.close, primitives.close),
  };
}

export function collectionKeptOn(
  { name }: StoredKind,
  adapter: PersistenceAdapter,
  coordinator: SingleProcessCoordinator = new SingleProcessCoordinator(),
): KeepCollection {
  return (config) =>
    persistedCollectionOptions({
      ...config,
      id: name,
      persistence: { adapter, coordinator },
      syncMode: "on-demand",
    });
}

export function keptCollectionsOver(store: KeptSqliteStore): KeptCollectionsDatabase {
  const coordinator = new SingleProcessCoordinator();

  return {
    keep: (stored) => (config) => {
      store.opened(stored).catch(() => undefined);

      return collectionKeptOn(stored, store.adapterAt(stored.version), coordinator)(config);
    },
    close: store.close,
    generations: store.generations,
    words: store.words,
    sized: store.sized,
  };
}
