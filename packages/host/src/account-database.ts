import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { Array as Arr, Effect, Option, Schema, type Scope } from "effect";
import {
  COUNT_KEYS,
  columnsByTable,
  HANDOVER,
  handoverStatements,
  type OpenCounts,
  OTHER_COLUMNS,
  OWN_COLUMNS,
  outboxDropped,
  type QueuesLeft,
  queueReads,
  queueStatements,
  queuesOf,
  type TableColumns,
} from "./account-queues.js";
import type { AccountSql, SqlStatement } from "./account-sql.js";
import { accountHeldKept, type HeldKeptStore } from "./held-kept.js";
import { keptResetCounted } from "./kept-openings.js";
import type { Parking } from "./kept-parking.js";
import type { SqlitePrimitives, SqliteValue } from "./kept-sqlite.js";
import { type KeptWords, keptWordsIn, keptWordsOnceOpen } from "./kept-words.js";
import {
  type AccountDatabase,
  type KeptCollectionsDatabase,
  type KeptCollectionsDriver,
  type KeptInTables,
  keepsInboxWords,
  keepsNoKind,
  keptBesideTables,
  keptCollectionsAt,
  LocalDatabaseFailed,
} from "./local-database.js";
import { accountDrafts, type LocalDrafts } from "./local-drafts.js";
import { accountRows } from "./local-rows.js";
import {
  CREATE_TABLES,
  HELD_IN_ORDER,
  isMigrated,
  type KeptHashes,
  keptHashes,
  keptRowsPlan,
  keptRowsStatements,
  META_ROWS,
  MIGRATED,
  ROWS_OF_OTHER_KINDS,
  UNSIZED_HELD_READS_GONE,
  USER_VERSION,
} from "./local-tables.js";
import { OTHER_DATABASE } from "./other-database.js";
import {
  SQLITE_MIGRATION_NAME,
  SQLITE_STORE,
  storageTelemetry,
  timed,
  timedEffect,
} from "./storage-telemetry.js";

const ACCOUNT_DATABASE_REPORT = {
  DAMAGED: "host.accountDatabase.damaged",
  QUEUES_UNREAD: "host.accountDatabase.queuesUnread",
  UNCOPIED: "host.accountDatabase.uncopied",
  UNCARRIED: "host.accountDatabase.uncarried",
  MARK_UNCLEARED: "host.accountDatabase.markUncleared",
} as const;

export const COLLECTIONS_TABLE = "collection_registry";

const CACHED_COLUMNS = {
  row: ["kind", "key", "row"],
  held: ["read", "workspace", "kind", "key", "position"],
  cursor: ["read", "workspace", "cursor"],
  held_read: ["read", "key", "version", "at", "size", "json"],
  meta: ["key", "value"],
} as const;

type CachedTable = keyof typeof CACHED_COLUMNS;

const CACHED_TABLES = ["row", "held", "cursor", "held_read", "meta"] as const;

const ROWS_A_STATEMENT = 500;

const ROW_AT = "copied_row_at";

const WITHOUT_ROWID = "SELECT name FROM pragma_table_list WHERE schema = 'main' AND wr = 1";

const COPIED_META = `key NOT IN (${COUNT_KEYS.map((key) => `'${key}'`).join(", ")})`;

function cachedCopied(columns: TableColumns): readonly SqlStatement[] {
  return CACHED_TABLES.flatMap((table) => {
    const there = columns.get(table);

    if (there === undefined) return [];
    const named = [...there].join(", ");
    const chosen = table === "meta" ? ` WHERE ${COPIED_META}` : "";

    return [
      {
        sql: `INSERT OR REPLACE INTO main.${table} (${named}) SELECT ${named} FROM ${OTHER_DATABASE}.${table}${chosen}`,
      },
    ];
  });
}

export function cachedStatements(
  rows: Readonly<Record<CachedTable, readonly unknown[]>>,
): readonly SqlStatement[] {
  return CACHED_TABLES.flatMap((table) => {
    const columns = CACHED_COLUMNS[table];
    const taken = columns.map((column) => `json_extract(value, '$.${column}')`).join(", ");

    return Arr.chunksOf(rows[table], ROWS_A_STATEMENT).map((chunk) => ({
      sql: `INSERT OR REPLACE INTO main.${table} (${columns.join(", ")}) SELECT ${taken} FROM json_each(?)`,
      params: [JSON.stringify(chunk)],
    }));
  });
}

const decodeSchema = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ type: Schema.String, name: Schema.String, sql: Schema.String })),
);

const schemaOf = (database: string) => `SELECT type, name, sql FROM ${database}.sqlite_master
WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
ORDER BY type = 'table' DESC, type = 'index' DESC`;

const TABLE_NAMED = "SELECT name FROM main.sqlite_master WHERE type = 'table' AND name = ?";

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

export async function fileCopied(sql: AccountSql, file: string, standsFor: string): Promise<void> {
  const standing = await sql.all(TABLE_NAMED, [standsFor]);

  if (standing.length > 0) return;
  const schema = decodeSchema(await sql.all(schemaOf(OTHER_DATABASE), [], file));

  await sql.batch(
    schema.flatMap(({ type, name, sql: made }) =>
      type === "table"
        ? [
            { sql: made },
            {
              sql: `INSERT INTO main.${quoted(name)} SELECT * FROM ${OTHER_DATABASE}.${quoted(name)}`,
            },
          ]
        : [{ sql: made }],
    ),
    file,
  );
}

async function* pagesOf(
  from: Pick<SqlitePrimitives, "all">,
  table: string,
  hasRowid: boolean,
): AsyncGenerator<SqlStatement> {
  const page = hasRowid
    ? `SELECT rowid AS ${ROW_AT}, * FROM ${quoted(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${ROWS_A_STATEMENT}`
    : `SELECT 0 AS ${ROW_AT}, * FROM ${quoted(table)} WHERE ? IS NOT NULL`;

  let after: SqliteValue = Number.MIN_SAFE_INTEGER;

  for (;;) {
    const rows = await from.all(page, [after]);
    const [first] = rows;

    if (first === undefined) return;
    const columns = Object.keys(first).filter((column) => column !== ROW_AT);
    const taken = columns.map((_, place) => `json_extract(value, '$[${place}]')`);

    yield {
      sql: `INSERT INTO main.${quoted(table)} (${columns.map(quoted).join(", ")}) SELECT ${taken.join(", ")} FROM json_each(?)`,
      params: [JSON.stringify(rows.map((row) => columns.map((column) => row[column])))],
    };

    if (!hasRowid || rows.length < ROWS_A_STATEMENT) return;
    after = rows.at(-1)?.[ROW_AT] ?? null;
  }
}

export async function rowsCopied(
  sql: AccountSql,
  from: Pick<SqlitePrimitives, "all">,
  standsFor: string,
): Promise<void> {
  const standing = await sql.all(TABLE_NAMED, [standsFor]);

  if (standing.length > 0) return;
  const schema = decodeSchema(await from.all(schemaOf("main"), []));
  const tables = schema.filter(({ type }) => type === "table");
  const last = tables.filter(({ name }) => name === standsFor);
  const others = tables.filter(({ name }) => name !== standsFor);
  const withoutRowid = new Set((await from.all(WITHOUT_ROWID, [])).map(({ name }) => name));
  const pages = (table: string) => pagesOf(from, table, !withoutRowid.has(table));
  const dropped = others.map(({ name }) => ({ sql: `DROP TABLE IF EXISTS main.${quoted(name)}` }));

  if (last.length === 0) return;
  await sql.batch([...dropped, ...others.map(({ sql: made }) => ({ sql: made }))]);

  try {
    for (const { name } of others) for await (const page of pages(name)) await sql.batch([page]);
    const lastPages: SqlStatement[] = [];

    for await (const page of pages(standsFor)) lastPages.push(page);

    await sql.batch([
      ...last.map(({ sql: made }) => ({ sql: made })),
      ...lastPages,
      ...schema.flatMap(({ type, sql: made }) => (type === "table" ? [] : [{ sql: made }])),
    ]);
  } catch (cause) {
    await sql.batch(dropped);
    throw cause;
  }
}

export interface QueuesUsedAgain {
  readonly marked: () => Promise<boolean>;
  readonly cleared: () => Promise<void>;
}

export interface EarlierStores {
  readonly usedAgain?: QueuesUsedAgain;
  readonly queues: (sql: AccountSql) => Promise<QueuesLeft | undefined>;
  readonly cached: (sql: AccountSql) => Promise<void>;
  readonly collections: (sql: AccountSql) => Promise<void>;
  readonly words: (sql: AccountSql) => Promise<void>;
}

export async function queuesLeftIn(sql: AccountSql, file: string): Promise<QueuesLeft> {
  return queuesOf(await sql.queueRows(file));
}

export async function cachedLeftIn(sql: AccountSql, file: string): Promise<void> {
  await sql.batch(cachedCopied(columnsByTable(await sql.all(OTHER_COLUMNS, [], file))), file);
}

const ownColumns = async (all: AccountSql["all"]) => columnsByTable(await all(OWN_COLUMNS));

async function ownQueues(all: AccountSql["all"], columns: TableColumns): Promise<QueuesLeft> {
  return queuesOf(await Promise.all(queueReads("main", columns).map((text) => all(text))));
}

export async function queuesLeftBy(open: () => Promise<AccountDatabase>): Promise<QueuesLeft> {
  const { sql, close } = await open();

  try {
    return await ownQueues(sql.all, await ownColumns(sql.all));
  } finally {
    await close();
  }
}

const reportedAs = (kind: string) => (cause: unknown) =>
  reportUnexpected(kind, { cause: failureKind(cause) }, cause);

const attempted = (kind: string, step: () => Promise<void>) =>
  Effect.tryPromise({ try: step, catch: (cause) => cause }).pipe(Effect.catch(reportedAs(kind)));

const NOTHING_LEFT: QueuesLeft = {
  drafts: [],
  counts: { opens: 0, seen: -1 },
};

const tablesReady = Effect.fnUntraced(function* (
  sql: AccountSql,
  hashes: KeptHashes,
  earlier: EarlierStores,
  salvaged: QueuesLeft | undefined,
) {
  yield* Effect.tryPromise(() => sql.batch([{ sql: CREATE_TABLES }, { sql: HELD_IN_ORDER }]));
  const columns = yield* Effect.tryPromise(() => ownColumns(sql.all));
  const own = yield* Effect.tryPromise(() => ownQueues(sql.all, columns));

  if (own.counts.opens === 0)
    yield* attempted(ACCOUNT_DATABASE_REPORT.UNCOPIED, () => earlier.cached(sql));

  const { usedAgain } = earlier;
  const migrated = isMigrated(yield* Effect.tryPromise(() => sql.all(USER_VERSION)));
  const marked = usedAgain !== undefined && (yield* Effect.tryPromise(usedAgain.marked));

  const read =
    migrated && !marked
      ? Option.some(undefined)
      : yield* Effect.tryPromise({
          try: () => earlier.queues(sql),
          catch: (cause) => cause,
        }).pipe(
          Effect.map(Option.some),
          Effect.catch((cause) =>
            Effect.as(reportedAs(ACCOUNT_DATABASE_REPORT.QUEUES_UNREAD)(cause), Option.none()),
          ),
        );

  const left = Option.getOrUndefined(read);
  const counts = salvaged === undefined ? own.counts : countsAfterDamage(salvaged, left);
  const plan = keptRowsPlan(yield* Effect.tryPromise(() => sql.all(META_ROWS)), hashes);

  const others =
    plan.upgrades && plan.unchanged !== undefined
      ? yield* Effect.tryPromise(() =>
          sql.all(ROWS_OF_OTHER_KINDS, [JSON.stringify(plan.unchanged)]),
        )
      : [];

  yield* Effect.tryPromise(() =>
    sql.batch([
      ...(migrated ? [] : [{ sql: UNSIZED_HELD_READS_GONE }]),
      ...keptRowsStatements(plan, others, hashes),
      ...outboxDropped(own, columns),
      ...queueStatements(salvaged ?? NOTHING_LEFT, HANDOVER.JOINED),
      ...handoverStatements(counts, left),
      ...(migrated || Option.isNone(read) ? [] : [{ sql: MIGRATED }]),
    ]),
  );

  if (marked && Option.isSome(read))
    yield* attempted(ACCOUNT_DATABASE_REPORT.MARK_UNCLEARED, usedAgain.cleared);
});

function countsAfterDamage(salvaged: QueuesLeft, left: QueuesLeft | undefined): OpenCounts {
  if (salvaged.counts.opens > 0) return salvaged.counts;

  return { opens: (left?.counts.seen ?? 0) + 1, seen: NOTHING_LEFT.counts.seen };
}

const DAMAGED = /database disk image is malformed|file is not a database/iu;

const decodeCause = Schema.decodeUnknownSync(
  Schema.Struct({
    message: Schema.optionalKey(Schema.String),
    cause: Schema.optionalKey(Schema.Unknown),
  }),
);

function isDamage(cause: unknown): boolean {
  if (!(cause instanceof Error)) return false;
  const { message = "", cause: earlier } = decodeCause(cause);

  return DAMAGED.test(message) || isDamage(earlier);
}

async function salvagedFrom(sql: AccountSql): Promise<QueuesLeft> {
  const all = (text: string) => sql.all(text).catch(() => []);

  return ownQueues(all, await ownColumns(all));
}

export interface AccountDatabasePlace {
  readonly open: () => Promise<AccountDatabase>;
  readonly setAside: () => Promise<void>;
  readonly earlier: EarlierStores;
}

export interface AccountStoreOpened {
  readonly rows: ReturnType<typeof accountRows>;
  readonly drafts: LocalDrafts;
  readonly held: HeldKeptStore;
  readonly words: () => Promise<KeptWords>;
  readonly collections: () => Promise<KeptCollectionsDatabase>;
  readonly tables: ((collectionsFile?: string) => Promise<KeptInTables>) | undefined;
  readonly parking: Parking | undefined;
}

export const openAccountDatabase = Effect.fn("host/openAccountDatabase")(function* (
  accountId: string,
  { open, setAside, earlier }: AccountDatabasePlace,
): Effect.fn.Return<AccountStoreOpened, LocalDatabaseFailed, Scope.Scope> {
  const hashes = yield* keptHashes;

  const telemetry = yield* storageTelemetry;

  const opening = Effect.tryPromise({
    try: () => timed(open, (timing) => telemetry.opened(SQLITE_STORE.ACCOUNT, timing)),
    catch: (cause) => cause,
  });

  const closed = (database: AccountDatabase) =>
    Effect.promise(() => database.close().catch(() => undefined));

  const ready = (salvaged: QueuesLeft | undefined) =>
    Effect.acquireRelease(
      Effect.flatMap(opening, (database) =>
        timedEffect(tablesReady(database.sql, hashes, earlier, salvaged), (timing) =>
          telemetry.migrated(SQLITE_STORE.ACCOUNT, SQLITE_MIGRATION_NAME.TABLES, timing),
        ).pipe(
          Effect.onError(() => closed(database)),
          Effect.as(database),
        ),
      ),
      closed,
    );

  const recovered = (cause: unknown) =>
    Effect.gen(function* () {
      yield* reportedAs(ACCOUNT_DATABASE_REPORT.DAMAGED)(cause);

      const salvaged = yield* Effect.acquireUseRelease(
        opening,
        ({ sql }) => Effect.promise(() => salvagedFrom(sql)),
        closed,
      ).pipe(Effect.orElseSucceed(() => NOTHING_LEFT));

      yield* Effect.tryPromise(setAside);
      yield* keptResetCounted;

      return yield* ready(salvaged);
    });

  const { sql, collections, tables, parking } = yield* ready(undefined).pipe(
    Effect.catch((cause) => (isDamage(cause) ? recovered(cause) : Effect.fail(cause))),
    Effect.mapError((cause) => new LocalDatabaseFailed({ accountId, cause })),
  );

  const services = yield* Effect.context<never>();

  const reportedFor = (kind: string) => (cause: unknown) =>
    Effect.runPromiseWith(services)(reportedAs(kind)(cause));

  const uncopied = reportedFor(ACCOUNT_DATABASE_REPORT.UNCOPIED);
  const uncarried = reportedFor(ACCOUNT_DATABASE_REPORT.UNCARRIED);
  const collectionsCopied = () => earlier.collections(sql).catch(uncopied);

  return {
    rows: accountRows(sql),
    drafts: accountDrafts(sql),
    held: accountHeldKept(sql, telemetry),
    words: async () => {
      try {
        await earlier.words(sql);
      } catch (cause) {
        await uncopied(cause);
        throw cause;
      }

      return keptWordsIn(sql);
    },
    collections: async () => {
      await collectionsCopied();

      return collections();
    },
    tables:
      tables === undefined
        ? undefined
        : async (collectionsFile) => {
            if (collectionsFile === undefined) await collectionsCopied();

            return tables(collectionsFile, uncarried);
          },
    parking,
  };
});

export const accountTablesOpened = (
  tables: AccountStoreOpened["tables"],
  accountId: string,
  collectionsFile?: string,
): Effect.Effect<KeptInTables | undefined, LocalDatabaseFailed> =>
  tables === undefined
    ? Effect.undefined
    : Effect.tryPromise({
        try: () => tables(collectionsFile),
        catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
      });

export const accountCollections = Effect.fnUntraced(function* (
  {
    words,
    collections,
    tables: openTables,
  }: Pick<AccountStoreOpened, "words" | "collections"> &
    Partial<Pick<AccountStoreOpened, "tables">>,
  driver: Pick<KeptCollectionsDriver, "kept" | "heldRows"> | undefined,
  accountId: string,
) {
  if (driver === undefined || keepsNoKind(driver.kept)) return undefined;
  const tables = yield* accountTablesOpened(openTables, accountId);

  const kept = yield* keptCollectionsAt(
    { open: collections, kept: driver.kept, heldRows: driver.heldRows },
    accountId,
    accountId,
  );

  const keptHere = keepsInboxWords(driver.kept)
    ? { ...kept, words: keptWordsOnceOpen(words) }
    : kept;

  return tables === undefined ? keptHere : keptBesideTables(keptHere, tables);
});
