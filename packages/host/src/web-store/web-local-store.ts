import type { KeptAnswer, KeptLoad, KeptName, QueuedEntry, RowsStore } from "@repo/sync";
import { Clock, Effect, Option, Schema } from "effect";
import { HELD_KEPT_CHARACTERS, type HeldKeptStore } from "../held-kept.js";
import {
  KEEPS_INBOX,
  keepsInboxOf,
  type LocalQueues,
  type LocalStoreBackendSeam,
} from "../local-copy.js";
import {
  KEPT_ROWS_GENERATION_VALUE,
  type KeptKinds,
  keptRowStands,
  keptRowsBroken,
  keptRowsHash,
  LocalDatabaseFailed,
  META_KEY,
} from "../local-database.js";
import { LOCAL_QUEUE, type LocalQueue, LocalQueueReadFailed } from "../local-queues.js";
import {
  type CollectionsDisk,
  earlyForgone,
  forgetAccountFolders,
  type WhileUnheld,
  webKeptCollections,
} from "./web-kept-collections.js";

const STORE_PREFIX = "vespin.local";

const DATABASE_VERSION = 1;

const HELD_DATABASE_VERSION = 1;

const QUEUES_DATABASE_VERSION = 2;

const QUEUE_STORE = {
  OUTBOX: "outbox",
  REFUSED: "refused",
  DRAFT: "draft",
  META: "meta",
} as const;

const QUEUE_STORES = [QUEUE_STORE.OUTBOX, QUEUE_STORE.REFUSED, QUEUE_STORE.DRAFT, QUEUE_STORE.META];

const GENERATION_KEY = "generation";

const OUTBOX_KEY_INDEX = "key";

const STORE = {
  ROW: "row",
  HELD: "held",
  CURSOR: "cursor",
  META: "meta",
} as const;

const HELD_READ_STORE = "heldRead";

const HELD_GONE_STORE = "heldGone";

const HELD_GONE_KEPT = 1024;

const HELD_GONE_AGE = "age";

const HELD_INDEX = {
  ROW: "row",
  ORDER: "order",
} as const;

const HELD_STORES = [HELD_READ_STORE, HELD_GONE_STORE];

const HELD_READ_INDEX = {
  READ_AGE: "readAge",
  AGE: "age",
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

interface HeldReadRecord {
  readonly read: string;
  readonly key: string;
  readonly version: number;
  readonly at: number;
  readonly size: number;
  readonly json: string;
}

interface MetaRecord {
  readonly key: string;
  readonly value: string;
}

interface OutboxRecord {
  readonly name: string;
  readonly key: string;
  readonly input: string;
  readonly at: number;
}

interface RefusedRecord {
  readonly entry: string;
}

interface DraftRecord {
  readonly task: string;
  readonly draft: string;
}

export interface TabLocks {
  readonly request: (
    name: string,
    options: { readonly ifAvailable: true },
    granted: (lock: Lock | null) => Promise<void> | undefined,
  ) => Promise<void>;
}

export interface HeldLocks {
  readonly query: () => Promise<{ readonly held?: readonly { readonly name?: string }[] }>;
}

export async function storeFreeFor(
  locks: HeldLocks | undefined,
  accountId: string,
): Promise<boolean> {
  if (locks === undefined) return false;
  const { held = [] } = await locks.query();

  return !held.some((lock) => lock.name === storeName(accountId));
}

export interface WebLocalStoreSeam {
  readonly databases: IDBFactory;
  readonly keyRange: typeof IDBKeyRange;
  readonly locks: TabLocks | undefined;
  readonly kept?: KeptKinds;
  readonly disk?: CollectionsDisk | undefined;
}

interface Standing {
  readonly database: IDBDatabase;
  writes: boolean;
  open: boolean;
}

function storeName(accountId: string): string {
  return `${STORE_PREFIX}:${accountId}`;
}

function heldStoreName(accountId: string): string {
  return `${storeName(accountId)}:held`;
}

function queuesStoreName(accountId: string): string {
  return `${storeName(accountId)}:queues`;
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
  const meta = database.createObjectStore(STORE.META, { keyPath: "key" });
  const generation: MetaRecord = { key: GENERATION_KEY, value: crypto.randomUUID() };
  meta.put(generation);
}

function heldUpgraded(database: IDBDatabase): void {
  const heldRead = database.createObjectStore(HELD_READ_STORE, { keyPath: ["read", "key"] });
  heldRead.createIndex(HELD_READ_INDEX.READ_AGE, ["read", "at"]);
  heldRead.createIndex(HELD_READ_INDEX.AGE, ["at", "size"]);
  const gone = database.createObjectStore(HELD_GONE_STORE, { keyPath: ["read", "key"] });
  gone.createIndex(HELD_GONE_AGE, "at");
}

function queuesUpgraded(database: IDBDatabase): void {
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

function opened(
  databases: IDBFactory,
  name: string,
  version: number,
  upgrade: (database: IDBDatabase) => void,
): Promise<IDBDatabase> {
  const request = databases.open(name, version);
  request.onupgradeneeded = () => upgrade(request.result);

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

async function aheadWritten(
  held: IDBObjectStore,
  range: IDBKeyRange,
  answer: KeptAnswer,
  ahead: readonly string[],
): Promise<void> {
  const workspace = answer.workspace ?? NO_WORKSPACE;
  const first = await requested(held.index(HELD_INDEX.ORDER).openCursor(range, "next"));
  // SAFETY: `held` holds only the records this module puts.
  const before = (first === null ? 0 : (first.value as HeldRecord).position) - ahead.length;

  for (const [at, key] of ahead.entries()) {
    const record: HeldRecord = {
      read: answer.read,
      workspace,
      kind: answer.kind,
      key,
      position: before + at,
    };

    held.put(record);
  }
}

async function appendedWritten(
  held: IDBObjectStore,
  range: IDBKeyRange,
  answer: KeptAnswer,
  appended: readonly string[],
  ahead: readonly string[],
): Promise<readonly string[]> {
  const workspace = answer.workspace ?? NO_WORKSPACE;

  for (const key of answer.deleted) held.delete([answer.read, workspace, key]);

  if (ahead.length > 0) await aheadWritten(held, range, answer, ahead);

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
        : await appendedWritten(held, range, answer, answer.held.appended, answer.held.ahead ?? []);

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

async function keptRowsUpgraded(transaction: IDBTransaction): Promise<void> {
  const row = transaction.objectStore(STORE.ROW);
  const held = transaction.objectStore(STORE.HELD);
  const cursor = transaction.objectStore(STORE.CURSOR);
  const standing = new Map<string, Set<string>>();

  // SAFETY: `row` holds only the records this module puts.
  for (const record of (await requested(row.getAll())) as RowRecord[]) {
    if (!keptRowStands(record.kind, record.row)) {
      row.delete([record.kind, record.key]);
      continue;
    }

    standing.set(record.kind, (standing.get(record.kind) ?? new Set()).add(record.key));
  }

  // SAFETY: `held` holds only the records this module puts.
  for (const record of (await requested(held.getAll())) as HeldRecord[]) {
    if (standing.get(record.kind)?.has(record.key) !== true)
      held.delete([record.read, record.workspace, record.key]);
  }

  // SAFETY: `cursor` holds only the records this module puts.
  for (const record of (await requested(cursor.getAll())) as CursorRecord[]) {
    const unread: CursorRecord = { ...record, cursor: null };
    cursor.put(unread);
  }
}

function hashKept(database: IDBDatabase, hash: string): Promise<void> {
  return inTransaction(database, LOAD_STORES, "readwrite", async (transaction) => {
    const meta = transaction.objectStore(STORE.META);
    // SAFETY: `meta` holds only the records this module puts.
    const stored = (await requested(meta.get(META_KEY.SCHEMA_HASH))) as MetaRecord | undefined;

    // SAFETY: `meta` holds only the records this module puts.
    const generation = (await requested(meta.get(META_KEY.ROWS_GENERATION))) as
      | MetaRecord
      | undefined;

    if (keptRowsBroken(generation?.value)) {
      for (const store of ANSWER_STORES) transaction.objectStore(store).clear();
    } else if (stored?.value !== hash) {
      await keptRowsUpgraded(transaction);
    }

    const hashed: MetaRecord = { key: META_KEY.SCHEMA_HASH, value: hash };

    const generated: MetaRecord = {
      key: META_KEY.ROWS_GENERATION,
      value: KEPT_ROWS_GENERATION_VALUE,
    };

    meta.put(hashed);
    meta.put(generated);
  });
}

const decodeMeta = Schema.decodeUnknownOption(
  Schema.Struct({ key: Schema.String, value: Schema.String }),
);

function generationKept(database: IDBDatabase): Promise<string> {
  return inTransaction(database, [STORE.META], "readwrite", async (transaction) => {
    const meta = transaction.objectStore(STORE.META);
    const stored = decodeMeta(await requested(meta.get(GENERATION_KEY)));

    if (Option.isSome(stored)) return stored.value.value;
    const record: MetaRecord = { key: GENERATION_KEY, value: crypto.randomUUID() };
    meta.put(record);

    return record.value;
  });
}

function queuesGenerationKept(database: IDBDatabase, generation: string): Promise<void> {
  return inTransaction(database, QUEUE_STORES, "readwrite", async (transaction) => {
    const meta = transaction.objectStore(QUEUE_STORE.META);
    const stored = decodeMeta(await requested(meta.get(GENERATION_KEY)));

    if (Option.isSome(stored) && stored.value.value === generation) return;
    transaction.objectStore(QUEUE_STORE.OUTBOX).clear();
    transaction.objectStore(QUEUE_STORE.REFUSED).clear();
    transaction.objectStore(QUEUE_STORE.DRAFT).clear();
    const record: MetaRecord = { key: GENERATION_KEY, value: generation };
    meta.put(record);
  });
}

function indexKeys(
  index: IDBIndex,
  range: IDBKeyRange | null,
): Promise<readonly { readonly key: IDBValidKey; readonly primaryKey: IDBValidKey }[]> {
  return new Promise((resolve, reject) => {
    const keys: { readonly key: IDBValidKey; readonly primaryKey: IDBValidKey }[] = [];
    const request = index.openKeyCursor(range);

    request.onerror = () => reject(request.error);

    request.onsuccess = () => {
      const cursor = request.result;

      if (cursor === null) return resolve(keys);
      keys.push({ key: cursor.key, primaryKey: cursor.primaryKey });
      cursor.continue();
    };
  });
}

const decodeAge = Schema.decodeUnknownOption(Schema.Tuple([Schema.Number, Schema.Number]));

const decodeGone = Schema.decodeUnknownOption(
  Schema.Struct({ at: Schema.Number, tab: Schema.String }),
);

const decodeLoaded = Schema.decodeUnknownOption(
  Schema.Struct({ version: Schema.Number, json: Schema.String }),
);

function heldReadWritten(
  database: IDBDatabase,
  keyRange: typeof IDBKeyRange,
  record: HeldReadRecord,
  bound: { readonly entries: number; readonly characters: number },
  answeredSince: (gone: { readonly at: number; readonly tab: string }) => boolean,
): Promise<void> {
  return inTransaction(database, HELD_STORES, "readwrite", async (transaction) => {
    const store = transaction.objectStore(HELD_READ_STORE);
    const age = store.index(HELD_READ_INDEX.AGE);
    const goneStore = transaction.objectStore(HELD_GONE_STORE);
    const gone = decodeGone(await requested(goneStore.get([record.read, record.key])));

    if (Option.isSome(gone) && !answeredSince(gone.value)) return;

    if (Option.isSome(gone)) goneStore.delete([record.read, record.key]);

    if (record.size > bound.characters) {
      store.delete([record.read, record.key]);

      return;
    }

    const last = await requested(age.openKeyCursor(null, "prev"));
    const newest = last === null ? Option.none() : decodeAge(last.key);

    store.put(
      Option.match(newest, {
        onNone: () => record,
        onSome: ([at]) => ({ ...record, at: Math.max(record.at, at + 1) }),
      }),
    );

    const own = await indexKeys(
      store.index(HELD_READ_INDEX.READ_AGE),
      keyRange.bound([record.read], [record.read, []]),
    );

    for (const { primaryKey } of own.slice(0, Math.max(0, own.length - bound.entries))) {
      store.delete(primaryKey);
    }

    let total = 0;

    for (const { key, primaryKey } of (await indexKeys(age, null)).toReversed()) {
      total += Option.match(decodeAge(key), { onNone: () => 0, onSome: ([, size]) => size });

      if (total > HELD_KEPT_CHARACTERS) store.delete(primaryKey);
    }
  });
}

function heldReadLoaded(
  database: IDBDatabase,
  { read, version, key }: { readonly read: string; readonly version: number; readonly key: string },
): Promise<string | undefined> {
  return inTransaction(database, [HELD_READ_STORE], "readonly", async (transaction) => {
    const record = await requested(transaction.objectStore(HELD_READ_STORE).get([read, key]));

    return Option.match(decodeLoaded(record), {
      onNone: () => undefined,
      onSome: (loaded) => (loaded.version === version ? loaded.json : undefined),
    });
  });
}

function heldReadDeleted(
  database: IDBDatabase,
  { read, key }: { readonly read: string; readonly key: string },
  gone: { readonly at: number; readonly tab: string },
): Promise<void> {
  return inTransaction(database, HELD_STORES, "readwrite", async (transaction) => {
    transaction.objectStore(HELD_READ_STORE).delete([read, key]);
    const goneStore = transaction.objectStore(HELD_GONE_STORE);
    goneStore.put({ read, key, ...gone });

    const aged = await requested(goneStore.index(HELD_GONE_AGE).getAllKeys());

    for (const primaryKey of aged.slice(0, Math.max(0, aged.length - HELD_GONE_KEPT))) {
      goneStore.delete(primaryKey);
    }
  });
}

function heldTried<A>(step: () => Promise<A>, fallback: A): Effect.Effect<A> {
  return Effect.tryPromise(step).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a kept held read was not read or written: ${failure._tag}`),
        fallback,
      ),
    ),
  );
}

function tabHeld(
  standing: Standing,
  rows: Standing,
  keyRange: typeof IDBKeyRange,
  tab: string,
): HeldKeptStore {
  const open = () => standing.open && rows.open;
  const writes = () => standing.writes && open();
  const loads = new Map<string, Map<string, number>>();

  const loadedAt = (read: string, key: string, at: number) => {
    const keys = loads.get(read) ?? new Map<string, number>();
    keys.set(key, at);
    loads.set(read, keys);
  };

  return {
    loaded: (name) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) => {
        if (!open()) return Effect.undefined;
        loadedAt(name.read, name.key, at);

        return heldTried(() => heldReadLoaded(standing.database, name), undefined);
      }),
    stored: (name) =>
      Effect.suspend(() =>
        open()
          ? heldTried(() => heldReadLoaded(standing.database, name), undefined)
          : Effect.undefined,
      ),
    kept: (name, json, bound) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) => {
        if (!writes()) return Effect.void;
        const record: HeldReadRecord = { ...name, at, size: json.length, json };
        const since = loads.get(name.read)?.get(name.key);

        const answeredSince = (gone: { readonly at: number; readonly tab: string }) =>
          gone.tab === tab || (since !== undefined && since > gone.at);

        return heldTried(
          () => heldReadWritten(standing.database, keyRange, record, bound, answeredSince),
          undefined,
        );
      }),
    forgotten: (name) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) => {
        if (!open()) return Effect.void;

        return heldTried(() => heldReadDeleted(standing.database, name, { at, tab }), undefined);
      }),
  };
}

const decodeOutbox = Schema.decodeUnknownOption(
  Schema.Struct({
    name: Schema.String,
    key: Schema.String,
    input: Schema.fromJsonString(Schema.Unknown),
    at: Schema.Number,
  }),
);

const decodeRefused = Schema.decodeUnknownOption(
  Schema.Struct({ entry: Schema.fromJsonString(Schema.Unknown) }),
);

const decodeRefusedText = Schema.decodeUnknownOption(Schema.Struct({ entry: Schema.String }));

async function recordsOf(
  store: IDBObjectStore,
): Promise<readonly { readonly seq: IDBValidKey; readonly record: unknown }[]> {
  const [seqs, records] = await Promise.all([
    requested(store.getAllKeys()),
    requested(store.getAll()),
  ]);

  return seqs.flatMap((seq, at) => (at < records.length ? [{ seq, record: records[at] }] : []));
}

async function outboxAdded(database: IDBDatabase, entry: QueuedEntry): Promise<void> {
  const record: OutboxRecord = {
    name: entry.name,
    key: entry.key,
    input: JSON.stringify(entry.input),
    at: entry.laidAt,
  };

  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const kept = await requested(outbox.index(OUTBOX_KEY_INDEX).count(entry.key));

    if (kept === 0) outbox.add(record);
  });
}

function outboxRemoved(database: IDBDatabase, key: string): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const seq = await requested(outbox.index(OUTBOX_KEY_INDEX).getKey(key));

    if (seq !== undefined) outbox.delete(seq);
  });
}

function outboxReplaced(database: IDBDatabase, entry: QueuedEntry): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const seq = await requested(outbox.index(OUTBOX_KEY_INDEX).getKey(entry.key));

    if (seq === undefined) return;
    const record = await requested(outbox.get(seq));

    if (record !== undefined) outbox.put({ ...record, input: JSON.stringify(entry.input) });
  });
}

function outboxRestored(database: IDBDatabase): Promise<readonly QueuedEntry[]> {
  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);

    return (await recordsOf(outbox)).flatMap(({ seq, record }) => {
      const entry = decodeOutbox(record);

      if (Option.isNone(entry)) outbox.delete(seq);

      return Option.match(entry, {
        onNone: () => [],
        onSome: ({ name, key, input, at }) => [{ name, key, input, laidAt: at }],
      });
    });
  });
}

async function refusedWritten(database: IDBDatabase, entries: readonly unknown[]): Promise<void> {
  const now = new Set(entries.map((entry) => JSON.stringify(entry)));

  return inTransaction(database, [QUEUE_STORE.REFUSED], "readwrite", async (transaction) => {
    const refused = transaction.objectStore(QUEUE_STORE.REFUSED);
    const stored = new Set<string>();

    for (const { seq, record } of await recordsOf(refused)) {
      const text = Option.match(decodeRefusedText(record), {
        onNone: () => undefined,
        onSome: ({ entry }) => entry,
      });

      if (text !== undefined && now.has(text)) stored.add(text);
      else refused.delete(seq);
    }

    for (const entry of now) {
      const record: RefusedRecord = { entry };

      if (!stored.has(entry)) refused.add(record);
    }
  });
}

function refusedRestored(database: IDBDatabase): Promise<readonly unknown[]> {
  return inTransaction(database, [QUEUE_STORE.REFUSED], "readonly", async (transaction) => {
    const records = await requested(transaction.objectStore(QUEUE_STORE.REFUSED).getAll());

    return records.flatMap((record) =>
      Option.match(decodeRefused(record), { onNone: () => [], onSome: ({ entry }) => [entry] }),
    );
  });
}

const decodeDraft = Schema.decodeUnknownOption(
  Schema.Struct({ draft: Schema.fromJsonString(Schema.Unknown) }),
);

function draftKept(database: IDBDatabase, task: string, json: string): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.DRAFT], "readwrite", async (transaction) => {
    const record: DraftRecord = { task, draft: json };
    transaction.objectStore(QUEUE_STORE.DRAFT).put(record);
  });
}

function draftSettled(database: IDBDatabase, task: string): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.DRAFT], "readwrite", async (transaction) => {
    transaction.objectStore(QUEUE_STORE.DRAFT).delete(task);
  });
}

function draftsRestored(database: IDBDatabase): Promise<readonly unknown[]> {
  return inTransaction(database, [QUEUE_STORE.DRAFT], "readonly", async (transaction) => {
    const records = await requested(transaction.objectStore(QUEUE_STORE.DRAFT).getAll());

    return records.flatMap((record) =>
      Option.match(decodeDraft(record), { onNone: () => [], onSome: ({ draft }) => [draft] }),
    );
  });
}

function tabQueues(standing: Standing, rows: Standing): LocalQueues {
  const writes = () => standing.writes && standing.open && rows.open;
  const { database } = standing;

  const written = (queue: LocalQueue, step: () => Promise<void>) =>
    Effect.suspend(() => {
      if (!writes()) return Effect.void;

      return Effect.tryPromise(step).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`the local ${queue} was not written: ${failure._tag}`),
        ),
      );
    });

  const draftWritten = (step: () => Promise<void>) =>
    Effect.suspend(() => {
      if (!writes()) return Effect.succeed(true);

      return Effect.tryPromise(step).pipe(
        Effect.as(true),
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(`the local ${LOCAL_QUEUE.DRAFT} was not written: ${failure._tag}`),
            false,
          ),
        ),
      );
    });

  const read = <A>(queue: LocalQueue, step: () => Promise<readonly A[]>) =>
    Effect.suspend(() => {
      if (!writes()) return Effect.succeed<readonly A[]>([]);

      return Effect.tryPromise({
        try: step,
        catch: (cause) => new LocalQueueReadFailed({ queue, cause }),
      });
    });

  return {
    outbox: {
      added: (entry) => written(LOCAL_QUEUE.OUTBOX, () => outboxAdded(database, entry)),
      removed: (entry) => written(LOCAL_QUEUE.OUTBOX, () => outboxRemoved(database, entry.key)),
      replaced: (entry) => written(LOCAL_QUEUE.OUTBOX, () => outboxReplaced(database, entry)),
      restored: read(LOCAL_QUEUE.OUTBOX, () => outboxRestored(database)),
    },
    refused: {
      keep: (entries) => written(LOCAL_QUEUE.REFUSED, () => refusedWritten(database, entries)),
      kept: read(LOCAL_QUEUE.REFUSED, () => refusedRestored(database)),
    },
    drafts: {
      kept: (task, draft) => draftWritten(() => draftKept(database, task, draft)),
      settled: (task) => draftWritten(() => draftSettled(database, task)),
      restored: read(LOCAL_QUEUE.DRAFT, () => draftsRestored(database)),
    },
  };
}

function whileUnheld(locks: TabLocks | undefined): WhileUnheld {
  return async (accountId, remove) => {
    if (locks === undefined) return remove();

    await locks.request(storeName(accountId), { ifAvailable: true }, (lock) =>
      lock === null ? undefined : remove(),
    );
  };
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
  const keep = new Set(
    kept === undefined ? [] : [storeName(kept), heldStoreName(kept), queuesStoreName(kept)],
  );

  const listed = await databases.databases().catch(() => []);

  await Promise.all(
    listed.flatMap(({ name }) =>
      name !== undefined && !keep.has(name) && isStoreName(name)
        ? [requested(databases.deleteDatabase(name)).catch(() => undefined)]
        : [],
    ),
  );
}

function standingOver(database: IDBDatabase, writes: boolean, gone: () => void = () => undefined) {
  return Effect.gen(function* () {
    const standing: Standing = { database, writes, open: true };

    database.onversionchange = (event) => {
      standing.open = false;
      database.close();

      if (event.newVersion === null) gone();
    };

    database.onclose = () => {
      standing.open = false;
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        standing.open = false;
      }),
    );

    return standing;
  });
}

function openedFor(
  databases: IDBFactory,
  name: string,
  version: number,
  upgrade: (database: IDBDatabase) => void,
) {
  return Effect.acquireRelease(
    Effect.tryPromise(() => opened(databases, name, version, upgrade)),
    (open) => Effect.sync(() => open.close()),
  );
}

export function webLocalStore({
  databases,
  keyRange,
  locks,
  kept = new Set(),
  disk,
}: WebLocalStoreSeam): LocalStoreBackendSeam {
  return {
    keepsInbox: disk === undefined ? KEEPS_INBOX.NEVER : keepsInboxOf(kept),
    open: (accountId, keeps) =>
      Effect.gen(function* () {
        const name = storeName(accountId);
        const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });
        const hash = yield* keptRowsHash;
        yield* Effect.sync(() => void forgetTabStores(databases, accountId));
        yield* Effect.forkScoped(
          Effect.andThen(
            earlyForgone(disk, accountId),
            Effect.ignore(
              Effect.tryPromise(() =>
                forgetAccountFolders(disk, (other) => other !== accountId, whileUnheld(locks)),
              ),
            ),
          ),
        );
        const lock = yield* writerLock(locks, name);

        if (!lock.granted) yield* Effect.forkScoped(earlyForgone(disk));

        const heldName = heldStoreName(accountId);
        const queuesName = queuesStoreName(accountId);

        const besideForgotten = () =>
          Promise.all(
            [heldName, queuesName].map((beside) =>
              requested(databases.deleteDatabase(beside)).catch(() => undefined),
            ),
          );

        let made = false;

        const database = yield* openedFor(databases, name, DATABASE_VERSION, (fresh) => {
          made = true;
          upgraded(fresh);
        }).pipe(Effect.mapError((failure) => failed(failure.cause)));

        const standing = yield* standingOver(database, lock.granted, () => void besideForgotten());

        if (made) yield* Effect.promise(besideForgotten);

        if (standing.writes) {
          yield* Effect.tryPromise({ try: () => hashKept(database, hash), catch: failed });
        }

        const held = !standing.open
          ? undefined
          : yield* openedFor(databases, heldName, HELD_DATABASE_VERSION, heldUpgraded).pipe(
              Effect.flatMap((opened) => standingOver(opened, lock.granted)),
              Effect.map((heldStanding) =>
                tabHeld(heldStanding, standing, keyRange, crypto.randomUUID()),
              ),
              Effect.catch((failure) =>
                Effect.as(
                  Effect.logWarning(`the held reads' store did not open: ${failure._tag}`),
                  undefined,
                ),
              ),
            );

        const queues =
          !standing.writes || !standing.open
            ? undefined
            : yield* Effect.tryPromise(() => generationKept(database)).pipe(
                Effect.flatMap((generation) =>
                  openedFor(databases, queuesName, QUEUES_DATABASE_VERSION, queuesUpgraded).pipe(
                    Effect.flatMap((opened) => standingOver(opened, lock.granted)),
                    Effect.tap((queuesStanding) =>
                      Effect.tryPromise(() =>
                        queuesGenerationKept(queuesStanding.database, generation),
                      ),
                    ),
                  ),
                ),
                Effect.map((queuesStanding) => tabQueues(queuesStanding, standing)),
                Effect.catch((failure) =>
                  Effect.as(
                    Effect.logWarning(`the queues' store did not open: ${failure._tag}`),
                    undefined,
                  ),
                ),
              );

        return {
          rows: tabRows(standing, keyRange, hash),
          held,
          queues,
          collections: lock.granted
            ? webKeptCollections(disk, kept, keeps, accountId)
            : Effect.undefined,
        };
      }),
    forget: (accountId) =>
      Effect.andThen(
        Effect.andThen(
          Effect.sync(() => void disk?.early?.forgotten()),
          earlyForgone(disk),
        ),
        Effect.tryPromise({
          try: () =>
            Promise.all([
              ...[storeName(accountId), heldStoreName(accountId), queuesStoreName(accountId)].map(
                (name) => requested(databases.deleteDatabase(name)),
              ),
              forgetAccountFolders(
                disk,
                (forgotten) => forgotten === accountId,
                whileUnheld(locks),
              ),
            ]),
          catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
        }),
      ).pipe(Effect.asVoid),
  };
}
