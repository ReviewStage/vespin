import { Option, Schema } from "effect";
import {
  COLLECTIONS_TABLE,
  cachedStatements,
  type EarlierStores,
  rowsCopied,
} from "../account-database.js";
import {
  countRecords,
  countsIn,
  countsOnceOpened,
  HANDOVER,
  handoverOf,
  type QueuesLeft,
  queuesOf,
} from "../account-queues.js";
import type { AccountSql } from "../account-sql.js";
import { WORDS_TABLE } from "../kept-words.js";
import { metaIn } from "../local-tables.js";
import { type StorageTelemetry, TAB_STORE, type TabStore, timed } from "../storage-telemetry.js";
import {
  DATABASE_VERSION,
  GENERATION_KEY,
  HELD_DATABASE_VERSION,
  HELD_READ_STORE,
  heldStoreName,
  heldUpgraded,
  inTransaction,
  OUTBOX_KEY_INDEX,
  type OutboxRecord,
  QUEUE_STORE,
  QUEUE_STORES,
  QUEUES_DATABASE_VERSION,
  queuesStoreName,
  queuesUpgraded,
  requested,
  STORE,
  storeName,
  type TabDatabase,
  upgraded,
} from "./tab-databases.js";
import { type AccountFiles, DATABASE_FILE, WORDS_FILE } from "./web-kept-collections.js";

const FIRST_VERSION = 0;

async function whereLeft<Answer>(
  databases: IDBFactory,
  name: string,
  version: number,
  upgrade: (database: IDBDatabase) => void,
  store: TabStore,
  telemetry: StorageTelemetry,
  step: (database: TabDatabase) => Promise<Answer>,
): Promise<Answer | undefined> {
  const connection = await timed(
    async () => {
      const request = databases.open(name, version);
      let absent = false;

      request.onupgradeneeded = ({ oldVersion }) => {
        absent = oldVersion === FIRST_VERSION;

        if (absent) request.transaction?.abort();
        else upgrade(request.result);
      };

      return requested(request).catch((cause) => {
        if (absent) return undefined;
        throw cause;
      });
    },
    (timing) => telemetry.tabOpened(store, timing),
  );

  if (connection === undefined) return undefined;

  try {
    return await step({ connection, store, telemetry });
  } finally {
    connection.close();
  }
}

function everyIn(
  database: TabDatabase,
  stores: readonly string[],
): Promise<readonly (readonly unknown[])[]> {
  return inTransaction(database, stores, "readonly", (transaction) =>
    Promise.all(stores.map((store) => requested(transaction.objectStore(store).getAll()))),
  );
}

async function generationsIn(database: TabDatabase, store: string): Promise<readonly string[]> {
  const [records = []] = await everyIn(database, [store]);
  const generation = metaIn(records).get(GENERATION_KEY);

  return generation === undefined ? [] : [generation];
}

const decodeOutboxRecord = Schema.decodeUnknownOption(
  Schema.Struct({
    name: Schema.String,
    key: Schema.String,
    input: Schema.String,
    at: Schema.Number,
  }),
);

function outboxRecord(row: QueuesLeft["outbox"][number], now: number): OutboxRecord {
  return {
    name: row.name,
    key: row.idempotency_key,
    input: row.input,
    at: row.kept_at ?? now,
  };
}

async function queuesLeft(
  databases: IDBFactory,
  accountId: string,
  telemetry: StorageTelemetry,
): Promise<QueuesLeft | undefined> {
  const generation = await whereLeft(
    databases,
    storeName(accountId),
    DATABASE_VERSION,
    upgraded,
    TAB_STORE.ROWS,
    telemetry,
    async (database) => (await generationsIn(database, STORE.META))[0],
  );

  if (generation === undefined) return undefined;

  return whereLeft(
    databases,
    queuesStoreName(accountId),
    QUEUES_DATABASE_VERSION,
    queuesUpgraded,
    TAB_STORE.QUEUES,
    telemetry,
    async (database) => {
      const [ofQueues] = await generationsIn(database, QUEUE_STORE.META);

      if (ofQueues !== generation) return undefined;
      const [outbox = [], ...rest] = await everyIn(database, QUEUE_STORES);

      const waiting = outbox
        .flatMap((record) => Option.toArray(decodeOutboxRecord(record)))
        .map(({ name, key, input, at }) => ({ name, idempotency_key: key, input, kept_at: at }));

      return queuesOf([waiting, ...rest]);
    },
  );
}

async function cachedLeft(
  databases: IDBFactory,
  accountId: string,
  sql: AccountSql,
  telemetry: StorageTelemetry,
): Promise<void> {
  const stores = [STORE.ROW, STORE.HELD, STORE.CURSOR, STORE.META];

  const lists = await whereLeft(
    databases,
    storeName(accountId),
    DATABASE_VERSION,
    upgraded,
    TAB_STORE.ROWS,
    telemetry,
    (database) => everyIn(database, stores),
  );

  if (lists === undefined) return;

  const heldReads = await whereLeft(
    databases,
    heldStoreName(accountId),
    HELD_DATABASE_VERSION,
    heldUpgraded,
    TAB_STORE.HELD,
    telemetry,
    (database) => everyIn(database, [HELD_READ_STORE]),
  );

  const [row = [], held = [], cursor = [], meta = []] = lists;
  const [heldRead = []] = heldReads ?? [];

  await sql.batch(cachedStatements({ row, held, cursor, meta, held_read: heldRead }));
}

export function tabStoresLeft(
  databases: IDBFactory,
  files: AccountFiles,
  accountId: string,
  telemetry: StorageTelemetry,
): EarlierStores {
  const copied = (file: string, table: string) => async (sql: AccountSql) => {
    const from = await files.beside(file);

    if (from === undefined) return;

    try {
      await rowsCopied(sql, from, table);
    } finally {
      await from.close();
    }
  };

  return {
    usedAgain: files.tabQueuesUsed,
    queues: () => queuesLeft(databases, accountId, telemetry),
    cached: (sql) => cachedLeft(databases, accountId, sql, telemetry),
    collections: copied(DATABASE_FILE, COLLECTIONS_TABLE),
    words: copied(WORDS_FILE, WORDS_TABLE),
  };
}

async function laidUnlessThere<Record>(
  store: IDBObjectStore,
  records: readonly Record[],
  there: (record: Record) => Promise<boolean>,
): Promise<void> {
  for (const record of records) if (!(await there(record))) store.put(record);
}

export function queuesTaken(
  database: TabDatabase,
  left: QueuesLeft | undefined,
  now: number,
): Promise<void> {
  return inTransaction(database, QUEUE_STORES, "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const refused = transaction.objectStore(QUEUE_STORE.REFUSED);
    const drafts = transaction.objectStore(QUEUE_STORE.DRAFT);
    const meta = transaction.objectStore(QUEUE_STORE.META);
    const own = countsIn(metaIn(await requested(meta.getAll())));
    const handover = left === undefined ? HANDOVER.NONE : handoverOf(own, left.counts);

    if (handover === HANDOVER.REPLACED)
      for (const store of [outbox, refused, drafts]) store.clear();

    if (left !== undefined && handover !== HANDOVER.NONE) {
      const keys = outbox.index(OUTBOX_KEY_INDEX);
      const said = queuesOf([[], await requested(refused.getAll())]).refused;

      await laidUnlessThere(
        outbox,
        left.outbox.map((row) => outboxRecord(row, now)),
        async ({ key }) => {
          return (await requested(keys.count(key))) > 0;
        },
      );

      await laidUnlessThere(refused, left.refused, async ({ entry }) =>
        said.some((kept) => kept.entry === entry),
      );

      await laidUnlessThere(drafts, left.drafts, async ({ task }) => {
        return (await requested(drafts.count(task))) > 0;
      });
    }

    for (const record of countRecords(countsOnceOpened(own, left?.counts))) meta.put(record);
  });
}
