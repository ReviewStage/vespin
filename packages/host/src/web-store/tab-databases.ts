import { type StorageTelemetry, type TabStore, timed } from "../storage-telemetry.js";

const STORE_PREFIX = "vespin.local";

export const DATABASE_VERSION = 1;

export const HELD_DATABASE_VERSION = 1;

export const QUEUES_DATABASE_VERSION = 2;

export const QUEUE_STORE = {
  OUTBOX: "outbox",
  REFUSED: "refused",
  DRAFT: "draft",
  META: "meta",
} as const;

export const QUEUE_STORES = [
  QUEUE_STORE.OUTBOX,
  QUEUE_STORE.REFUSED,
  QUEUE_STORE.DRAFT,
  QUEUE_STORE.META,
];

export const GENERATION_KEY = "generation";

export const OUTBOX_KEY_INDEX = "key";

export const STORE = {
  ROW: "row",
  HELD: "held",
  CURSOR: "cursor",
  META: "meta",
} as const;

export const HELD_READ_STORE = "heldRead";

export const HELD_GONE_STORE = "heldGone";

export const HELD_GONE_KEPT = 1024;

export const HELD_GONE_AGE = "age";

export const HELD_INDEX = {
  ROW: "row",
  ORDER: "order",
} as const;

export const HELD_READ_INDEX = {
  READ_AGE: "readAge",
  AGE: "age",
} as const;

export interface OutboxRecord {
  readonly name: string;
  readonly key: string;
  readonly input: string;
  readonly at: number;
}

export interface RefusedRecord {
  readonly entry: string;
}

export interface DraftRecord {
  readonly task: string;
  readonly draft: string;
}

export interface MetaRecord {
  readonly key: string;
  readonly value: string;
}

export function storeName(accountId: string): string {
  return `${STORE_PREFIX}:${accountId}`;
}

export function heldStoreName(accountId: string): string {
  return `${storeName(accountId)}:held`;
}

export function queuesStoreName(accountId: string): string {
  return `${storeName(accountId)}:queues`;
}

export function isStoreName(name: string): boolean {
  return name.startsWith(`${STORE_PREFIX}:`);
}

export function requested<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new DOMException("", "AbortError"));
  });
}

export interface TabDatabase {
  readonly connection: IDBDatabase;
  readonly store: TabStore;
  readonly telemetry: StorageTelemetry;
}

async function transacted<T>(
  database: IDBDatabase,
  stores: readonly string[],
  mode: IDBTransactionMode,
  step: (transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  const transaction = database.transaction(stores, mode);
  const done = committed(transaction);
  done.catch(() => undefined);

  try {
    const result = await step(transaction);
    await done;

    return result;
  } catch (cause) {
    try {
      transaction.abort();
    } catch {}

    await done.catch(() => undefined);
    throw cause;
  }
}

export function inTransaction<T>(
  { connection, store, telemetry }: TabDatabase,
  stores: readonly string[],
  mode: IDBTransactionMode,
  step: (transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  return timed(
    () => transacted(connection, stores, mode, step),
    (timing) => telemetry.tabTransacted(store, mode, timing),
  );
}

export function upgraded(database: IDBDatabase): void {
  database.createObjectStore(STORE.ROW, { keyPath: ["kind", "key"] });
  const held = database.createObjectStore(STORE.HELD, { keyPath: ["read", "workspace", "key"] });
  held.createIndex(HELD_INDEX.ROW, ["kind", "key"]);
  held.createIndex(HELD_INDEX.ORDER, ["read", "workspace", "position"]);
  database.createObjectStore(STORE.CURSOR, { keyPath: ["read", "workspace"] });
  const meta = database.createObjectStore(STORE.META, { keyPath: "key" });
  const generation: MetaRecord = { key: GENERATION_KEY, value: crypto.randomUUID() };
  meta.put(generation);
}

export function heldUpgraded(database: IDBDatabase): void {
  const heldRead = database.createObjectStore(HELD_READ_STORE, { keyPath: ["read", "key"] });
  heldRead.createIndex(HELD_READ_INDEX.READ_AGE, ["read", "at"]);
  heldRead.createIndex(HELD_READ_INDEX.AGE, ["at", "size"]);
  const gone = database.createObjectStore(HELD_GONE_STORE, { keyPath: ["read", "key"] });
  gone.createIndex(HELD_GONE_AGE, "at");
}

export function queuesUpgraded(database: IDBDatabase): void {
  const stands = (store: string) => database.objectStoreNames.contains(store);

  if (!stands(QUEUE_STORE.OUTBOX)) {
    const outbox = database.createObjectStore(QUEUE_STORE.OUTBOX, {
      keyPath: "seq",
      autoIncrement: true,
    });

    outbox.createIndex(OUTBOX_KEY_INDEX, "key", { unique: true });
  }

  if (!stands(QUEUE_STORE.REFUSED)) {
    database.createObjectStore(QUEUE_STORE.REFUSED, { keyPath: "seq", autoIncrement: true });
  }

  if (!stands(QUEUE_STORE.DRAFT))
    database.createObjectStore(QUEUE_STORE.DRAFT, { keyPath: "task" });

  if (!stands(QUEUE_STORE.META)) database.createObjectStore(QUEUE_STORE.META, { keyPath: "key" });
}

export async function opened(
  databases: IDBFactory,
  name: string,
  version: number,
  upgrade: (database: IDBDatabase) => void,
  store: TabStore,
  telemetry: StorageTelemetry,
): Promise<TabDatabase> {
  const connection = await timed(
    async () => {
      const request = databases.open(name, version);
      request.onupgradeneeded = () => upgrade(request.result);

      return requested(request);
    },
    (timing) => telemetry.tabOpened(store, timing),
  );

  return { connection, store, telemetry };
}
