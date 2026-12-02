import type { LocalStoreBackendSeam } from "@repo/host/effect";
import { keptRowsHash, LocalDatabaseFailed, META_KEY } from "@repo/host/local-database";
import type { KeptAnswer, KeptLoad, KeptName, RowsStore } from "@repo/sync";
import { Effect } from "effect";

const STORE_PREFIX = "vespin.local";

const DATABASE_VERSION = 1;

const STORE = {
  ROW: "row",
  HELD: "held",
  CURSOR: "cursor",
  META: "meta",
} as const;

const HELD_INDEX = {
  ROW: "row",
  ORDER: "order",
} as const;

const NO_WORKSPACE = "";

const ANSWER_STORES = [STORE.ROW, STORE.HELD, STORE.CURSOR];

const LOAD_STORES = [STORE.ROW, STORE.HELD, STORE.CURSOR, STORE.META];

interface RowRecord {
  readonly kind: string;
  readonly key: string;
  readonly row: string;
}

interface HeldRecord {
  readonly read: string;
  readonly workspace: string;
  readonly kind: string;
  readonly key: string;
  readonly position: number;
}

interface CursorRecord {
  readonly read: string;
  readonly workspace: string;
  readonly cursor: string | null;
}

interface MetaRecord {
  readonly key: string;
  readonly value: string;
}

export interface TabLocks {
  readonly request: (
    name: string,
    options: { readonly ifAvailable: true },
    granted: (lock: Lock | null) => Promise<void> | undefined,
  ) => Promise<void>;
}

export interface WebLocalStoreSeam {
  readonly databases: IDBFactory;
  readonly keyRange: typeof IDBKeyRange;
  readonly locks: TabLocks | undefined;
}

interface Standing {
  readonly database: IDBDatabase;
  writes: boolean;
  open: boolean;
}

function storeName(accountId: string): string {
  return `${STORE_PREFIX}:${accountId}`;
}

function isStoreName(name: string): boolean {
  return name.startsWith(`${STORE_PREFIX}:`);
}

function requested<T>(request: IDBRequest<T>): Promise<T> {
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

async function inTransaction<T>(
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

function readRange(keyRange: typeof IDBKeyRange, read: string, workspace: string): IDBKeyRange {
  return keyRange.bound([read, workspace], [read, workspace, []]);
}

function upgraded(database: IDBDatabase): void {
  database.createObjectStore(STORE.ROW, { keyPath: ["kind", "key"] });
  const held = database.createObjectStore(STORE.HELD, { keyPath: ["read", "workspace", "key"] });
  held.createIndex(HELD_INDEX.ROW, ["kind", "key"]);
  held.createIndex(HELD_INDEX.ORDER, ["read", "workspace", "position"]);
  database.createObjectStore(STORE.CURSOR, { keyPath: ["read", "workspace"] });
  database.createObjectStore(STORE.META, { keyPath: "key" });
}

function opened(databases: IDBFactory, name: string): Promise<IDBDatabase> {
  const request = databases.open(name, DATABASE_VERSION);
  request.onupgradeneeded = () => upgraded(request.result);

  return requested(request);
}

async function everyHeldWritten(
  held: IDBObjectStore,
  range: IDBKeyRange,
  answer: KeptAnswer,
  every: readonly string[],
): Promise<readonly string[]> {
  const workspace = answer.workspace ?? NO_WORKSPACE;
  // SAFETY: `held` holds only the records this module puts.
  const stored = (await requested(held.getAll(range))) as HeldRecord[];
  const now = new Map(every.map((key, position) => [key, position]));
  const was = new Map(stored.map((record) => [record.key, record.position]));

  for (const key of was.keys()) if (!now.has(key)) held.delete([answer.read, workspace, key]);

  for (const [key, position] of now) {
    if (was.get(key) === position) continue;
    const record: HeldRecord = { read: answer.read, workspace, kind: answer.kind, key, position };
    held.put(record);
  }

  return [...was.keys()].filter((key) => !now.has(key));
}

async function appendedWritten(
  held: IDBObjectStore,
  range: IDBKeyRange,
  answer: KeptAnswer,
  appended: readonly string[],
): Promise<readonly string[]> {
  const workspace = answer.workspace ?? NO_WORKSPACE;

  for (const key of answer.deleted) held.delete([answer.read, workspace, key]);

  const last = await requested(held.index(HELD_INDEX.ORDER).openCursor(range, "prev"));
  // SAFETY: `held` holds only the records this module puts.
  const after = last === null ? 0 : (last.value as HeldRecord).position + 1;

  for (const [at, key] of appended.entries()) {
    const record: HeldRecord = {
      read: answer.read,
      workspace,
      kind: answer.kind,
      key,
      position: after + at,
    };

    held.put(record);
  }

  return answer.deleted;
}

function written(
  database: IDBDatabase,
  keyRange: typeof IDBKeyRange,
  answer: KeptAnswer,
): Promise<void> {
  const workspace = answer.workspace ?? NO_WORKSPACE;
  const cursor = answer.cursor === undefined ? null : JSON.stringify(answer.cursor);

  const rows = answer.upserted.map(
    ({ key, row }): RowRecord => ({ kind: answer.kind, key, row: JSON.stringify(row) }),
  );

  return inTransaction(database, ANSWER_STORES, "readwrite", async (transaction) => {
    const held = transaction.objectStore(STORE.HELD);
    const row = transaction.objectStore(STORE.ROW);
    const range = readRange(keyRange, answer.read, workspace);

    const left =
      "every" in answer.held
        ? await everyHeldWritten(held, range, answer, answer.held.every)
        : await appendedWritten(held, range, answer, answer.held.appended);

    for (const record of rows) row.put(record);

    const letGo = [...new Set([...answer.deleted, ...left])];

    const holders = await Promise.all(
      letGo.map((key) => requested(held.index(HELD_INDEX.ROW).count([answer.kind, key]))),
    );

    for (const [at, key] of letGo.entries()) if (holders[at] === 0) row.delete([answer.kind, key]);

    const record: CursorRecord = { read: answer.read, workspace, cursor };
    transaction.objectStore(STORE.CURSOR).put(record);
  });
}

function loadedFrom(
  database: IDBDatabase,
  keyRange: typeof IDBKeyRange,
  hash: string,
  name: KeptName,
): Promise<KeptLoad | undefined> {
  const workspace = name.workspace ?? NO_WORKSPACE;

  return inTransaction(database, LOAD_STORES, "readonly", async (transaction) => {
    // SAFETY: `meta` holds only the records this module puts.
    const meta = (await requested(transaction.objectStore(STORE.META).get(META_KEY.SCHEMA_HASH))) as
      | MetaRecord
      | undefined;

    if (meta?.value !== hash) return undefined;

    // SAFETY: `cursor` holds only the records this module puts.
    const stored = (await requested(
      transaction.objectStore(STORE.CURSOR).get([name.read, workspace]),
    )) as CursorRecord | undefined;

    if (stored === undefined) return undefined;

    // SAFETY: `held` holds only the records this module puts.
    const held = (await requested(
      transaction
        .objectStore(STORE.HELD)
        .index(HELD_INDEX.ORDER)
        .getAll(readRange(keyRange, name.read, workspace)),
    )) as HeldRecord[];

    const row = transaction.objectStore(STORE.ROW);

    // SAFETY: `row` holds only the records this module puts.
    const records = (await Promise.all(
      held.map((record) => requested(row.get([record.kind, record.key]))),
    )) as (RowRecord | undefined)[];

    const rows = records.flatMap((record) =>
      record === undefined ? [] : [JSON.parse(record.row)],
    );

    return { rows, cursor: stored.cursor === null ? undefined : JSON.parse(stored.cursor) };
  });
}

function hashKept(database: IDBDatabase, hash: string): Promise<void> {
  return inTransaction(database, LOAD_STORES, "readwrite", async (transaction) => {
    const meta = transaction.objectStore(STORE.META);
    // SAFETY: `meta` holds only the records this module puts.
    const stored = (await requested(meta.get(META_KEY.SCHEMA_HASH))) as MetaRecord | undefined;

    if (stored?.value === hash) return;

    for (const store of ANSWER_STORES) transaction.objectStore(store).clear();
    const record: MetaRecord = { key: META_KEY.SCHEMA_HASH, value: hash };
    meta.put(record);
  });
}

function writerLock(locks: TabLocks | undefined, name: string) {
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ readonly granted: boolean; readonly release: () => void }>((resolve) => {
          const held = Promise.withResolvers<void>();
          const release = () => held.resolve();

          if (locks === undefined) return resolve({ granted: false, release });

          locks
            .request(name, { ifAvailable: true }, (lock) => {
              resolve({ granted: lock !== null, release });

              return lock === null ? undefined : held.promise;
            })
            .catch(() => resolve({ granted: false, release }));
        }),
    ),
    ({ release }) => Effect.sync(release),
  );
}

function tabRows(standing: Standing, keyRange: typeof IDBKeyRange, hash: string): RowsStore {
  return {
    answered: (answer) =>
      Effect.suspend(() => {
        if (!standing.writes || !standing.open) return Effect.void;

        return Effect.tryPromise(() => written(standing.database, keyRange, answer)).pipe(
          Effect.catch((failure) =>
            Effect.sync(() => {
              standing.writes = false;
            }).pipe(
              Effect.andThen(
                Effect.logWarning(
                  `the local rows of ${answer.read} were not written, and the tab writes no more: ${failure._tag}`,
                ),
              ),
            ),
          ),
        );
      }),
    loaded: (name) =>
      Effect.suspend(() => {
        if (!standing.open) return Effect.undefined;

        return Effect.tryPromise(() => loadedFrom(standing.database, keyRange, hash, name)).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(`the local rows of ${name.read} were not loaded: ${failure._tag}`),
              undefined,
            ),
          ),
        );
      }),
  };
}

export async function forgetTabStores(databases: IDBFactory, kept?: string): Promise<void> {
  const keep = kept === undefined ? undefined : storeName(kept);
  const listed = await databases.databases().catch(() => []);

  await Promise.all(
    listed.flatMap(({ name }) =>
      name !== undefined && name !== keep && isStoreName(name)
        ? [requested(databases.deleteDatabase(name)).catch(() => undefined)]
        : [],
    ),
  );
}

export function webLocalStore({
  databases,
  keyRange,
  locks,
}: WebLocalStoreSeam): LocalStoreBackendSeam {
  return {
    keepsCollections: false,
    open: (accountId) =>
      Effect.gen(function* () {
        const name = storeName(accountId);
        const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });
        const hash = yield* keptRowsHash;
        yield* Effect.sync(() => void forgetTabStores(databases, accountId));
        const lock = yield* writerLock(locks, name);

        const database = yield* Effect.acquireRelease(
          Effect.tryPromise({ try: () => opened(databases, name), catch: failed }),
          (open) => Effect.sync(() => open.close()),
        );

        const standing: Standing = { database, writes: lock.granted, open: true };

        database.onversionchange = () => {
          standing.open = false;
          database.close();
        };

        database.onclose = () => {
          standing.open = false;
        };

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            standing.open = false;
          }),
        );

        if (standing.writes) {
          yield* Effect.tryPromise({ try: () => hashKept(database, hash), catch: failed });
        }

        return {
          rows: tabRows(standing, keyRange, hash),
          queues: undefined,
          collections: Effect.undefined,
        };
      }),
    forget: (accountId) =>
      Effect.tryPromise({
        try: () => requested(databases.deleteDatabase(storeName(accountId))),
        catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
      }).pipe(Effect.asVoid),
  };
}
