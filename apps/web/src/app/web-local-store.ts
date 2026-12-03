/**
 * web-local-store.ts -- the tab's local store of the account's kept reads and its waiting writes in IndexedDB: one database per account, each answer written in one transaction, one tab of an account writing under a Web Lock while every other reads, and the database deleted at sign-out.
 *
 * This is the web's backend of the host's local copy
 * (`LocalStoreBackendSeam`, `@repo/host`'s `local-copy.ts`), so a page load
 * draws each kept read, the task list and the Inbox among them, from what
 * the last load kept and asks the service only past its cursor, as the Mac
 * does from SQLite. It keeps what `local-rows.ts` keeps there, in the same
 * shapes: `row` (each kind's synced rows, as JSON), `held` (the keys each
 * read holds, in its order), `cursor` (each read's cursor, as JSON), and
 * `meta` (the schema hash, `keptRowsHash`). Each answer is written in one
 * readwrite transaction over the first three, so a tab closed mid-write
 * leaves the answer before it whole, and a load reads a read's cursor and
 * its rows in one transaction, so they are always one committed answer's.
 *
 * The tab that writes keeps the account's two queues too (`local-queues.ts`)
 * in a third database of the account's, as SQLite's `outbox` and `refused`
 * keep them: `outbox` its waiting writes, each under its idempotency key in
 * the order first kept, and `refused` the agent messages the service
 * refused, each as JSON. Every other tab keeps none, its waiting writes and
 * refused messages held in memory for its life as they were before any were
 * kept, and lays none back, since what the store holds is the writer's and
 * a second tab laying it back would send it twice. A write the writer sent
 * before its page closed and that the service took is laid back and sent
 * again under the same key, which the service answers as written already,
 * so it stands down without being written twice. It is a database of its
 * own for the reasons the held reads' is, opened only by the writer, at
 * version 1, beside the first and only while it stands, and deleted with it.
 * An entry kept in another shape is dropped as it is read back, never sent,
 * and so is one kept more than a week before, well inside the 30 days the
 * service remembers a key it took. The queues keep the generation of the
 * rows' store they were kept beside, a random id it is made with, and are
 * let go where it moved, so a previous session's writes are never laid
 * back even where a build that keeps none made the rows' store again.
 *
 * One tab of an account writes: the one that holds the account's Web Lock,
 * asked for once as the store opens and held until it closes. A tab that
 * finds it held reads the store as each of its reads first stands and
 * writes nothing until it is loaded again, even once the writer closes,
 * because its pool hands the store only what moved since the store's rows
 * it loaded, and those may since have moved under the other tab; a load
 * after the writer closed takes the lock and writes on from the rows it
 * loaded itself. A browser with no Web Locks writes nothing, so it never
 * writes beside another tab.
 *
 * The browser keeps only the store of the account signed in now: an open
 * deletes every other account's, so a session that ended with no tab open
 * (signed out from the admin dashboard, which deletes them itself, expired,
 * or ended elsewhere) leaves its copy no longer than the next sign-in.
 *
 * A writer that opens on a schema hash other than its build's clears the
 * kept lists, as SQLite's open does; a reader on another hash loads none,
 * since the writer may be a build of other row shapes. A write that fails,
 * and a database closed or deleted under the tab (a sign-out in another
 * tab, the browser evicting it or the person clearing it) stops the tab's
 * writes until it is loaded again, so what the store holds stays each
 * read's last whole answer, and a load from a closed database answers none,
 * so the read waits on the service's whole answer. A database missing at a
 * load is made again, empty, and every read reads whole once.
 *
 * Each held read's last answer (`held-kept.ts`) is kept in a second
 * database of the account's, `heldRead` its one store, as SQLite's
 * `held_read` keeps it: by its read and key, at its read's version, each
 * read's newest `entries` keys and every read's newest answers up to its
 * total bound, so a page load can draw a task page or a transcript before
 * the service answers. A version raised past what a build kept answers none
 * and reads from the service; the schema hash leaves them alone, as
 * SQLite's does, since each read versions its own. It is a database of its
 * own rather than a store raised into the first, so a build without it
 * still opens the first at its own version, and its every-other-account
 * sweep deletes this one as it does any store but its account's. It is
 * written under the same lock, opened, closed, and deleted beside the
 * first, and one that will not open leaves the held reads unkept. A build
 * that keeps none deletes the first alone at a sign-out, so this one goes
 * as a tab standing open sees the first deleted, and as the first is made
 * again where none stood open. The queues' database goes the same way, so
 * a previous session's writes are never laid back.
 */

import {
  HELD_KEPT_CHARACTERS,
  type HeldKeptStore,
  type LocalQueues,
  type LocalStoreBackendSeam,
} from "@repo/host/effect";
import { keptRowsHash, LocalDatabaseFailed, META_KEY } from "@repo/host/local-database";
import {
  LOCAL_QUEUE,
  type LocalQueue,
  LocalQueueReadFailed,
  OUTBOX_LAID_BACK_FOR_MS,
} from "@repo/host/local-queues";
import type { KeptAnswer, KeptLoad, KeptName, QueuedEntry, RowsStore } from "@repo/sync";
import { Clock, Effect, Option, Schema } from "effect";

/** What every account's database and lock is named after. */
const STORE_PREFIX = "vespin.local";

/** The database's version, raised where its stores or indexes change. */
const DATABASE_VERSION = 1;

/** The held reads' database's version, raised where its store or indexes change. */
const HELD_DATABASE_VERSION = 1;

/** The queues' database's version, raised where its stores or indexes change. */
const QUEUES_DATABASE_VERSION = 1;

/** The queues' database's stores, as `local-database.ts` names SQLite's tables. */
const QUEUE_STORE = {
  OUTBOX: "outbox",
  REFUSED: "refused",
  META: "meta",
} as const;

/** The stores a queues' generation check spans. */
const QUEUE_STORES = [QUEUE_STORE.OUTBOX, QUEUE_STORE.REFUSED, QUEUE_STORE.META];

/**
 * The `meta` key of the rows' store's generation, a random id it is made
 * with, which the queues' store keeps under the same key as the generation
 * its writes were kept beside.
 */
const GENERATION_KEY = "generation";

/** The index on `outbox` by each write's idempotency key, unique as SQLite's `idempotency_key` is. */
const OUTBOX_KEY_INDEX = "key";

/** The object stores, as `local-database.ts` names SQLite's tables. */
const STORE = {
  ROW: "row",
  HELD: "held",
  CURSOR: "cursor",
  META: "meta",
} as const;

/** The held reads' database's one store. */
const HELD_READ_STORE = "heldRead";

/** The held reads' database's store of the keys let go for good, and by which tab, under which no tab keeps an answer it held from before. */
const HELD_GONE_STORE = "heldGone";

/** How many keys let go for good are remembered, the oldest forgotten first past it. */
const HELD_GONE_KEPT = 1024;

/** The index on `heldGone` by when each key was let go, oldest first. */
const HELD_GONE_AGE = "age";

/** The indexes on `held`. */
const HELD_INDEX = {
  /** Each read's keys by the row they name, as a let-go asks whether any read still holds one. */
  ROW: "row",
  /** Each read's keys in its order, as a load and an append read them. */
  ORDER: "order",
} as const;

/** The stores a held read's write or delete spans. */
const HELD_STORES = [HELD_READ_STORE, HELD_GONE_STORE];

/** The indexes on `heldRead`. */
const HELD_READ_INDEX = {
  /** Each read's answers, oldest kept first, as its `entries` bound lets the oldest go. */
  READ_AGE: "readAge",
  /** Every answer's age and size, oldest kept first, as the total bound reads them without their JSON. */
  AGE: "age",
} as const;

/** The workspace a read that names none is kept under. */
const NO_WORKSPACE = "";

/** The stores an answer's write spans. */
const ANSWER_STORES = [STORE.ROW, STORE.HELD, STORE.CURSOR];

/** The stores a load spans. */
const LOAD_STORES = [STORE.ROW, STORE.HELD, STORE.CURSOR, STORE.META];

/** A `row` record: a kind's synced row by its key, as its JSON. */
interface RowRecord {
  readonly kind: string;
  readonly key: string;
  readonly row: string;
}

/** A `held` record: a key a read holds, at its place in the read's order. */
interface HeldRecord {
  readonly read: string;
  readonly workspace: string;
  readonly kind: string;
  readonly key: string;
  readonly position: number;
}

/** A `cursor` record: a read's cursor, as its JSON, none where it answered none. */
interface CursorRecord {
  readonly read: string;
  readonly workspace: string;
  readonly cursor: string | null;
}

/** A `heldRead` record: a held read's last answer under its key, at its read's version, as JSON, and when and how large it was kept. */
interface HeldReadRecord {
  readonly read: string;
  readonly key: string;
  readonly version: number;
  readonly at: number;
  readonly size: number;
  readonly json: string;
}

/** A `meta` record. */
interface MetaRecord {
  readonly key: string;
  readonly value: string;
}

/** An `outbox` record: a waiting write by its declaration's name and its idempotency key, its input's kept form as JSON, and when it was kept; the store numbers it (`seq`) in the order it was first kept. */
interface OutboxRecord {
  readonly name: string;
  readonly key: string;
  readonly input: string;
  readonly at: number;
}

/** A `refused` record: a refused agent message as JSON; the store numbers it (`seq`) in the order it was first kept. */
interface RefusedRecord {
  readonly entry: string;
}

/** The browser's Web Locks, as the store asks for its writer's lock. */
export interface TabLocks {
  readonly request: (
    name: string,
    options: { readonly ifAvailable: true },
    granted: (lock: Lock | null) => Promise<void> | undefined,
  ) => Promise<void>;
}

/** The browser's IndexedDB and Web Locks, as the store is handed them. */
export interface WebLocalStoreSeam {
  readonly databases: IDBFactory;
  readonly keyRange: typeof IDBKeyRange;
  /** None where the browser has no Web Locks, so the tab never writes. */
  readonly locks: TabLocks | undefined;
}

/** One account's open database, and whether this tab writes it. */
interface Standing {
  readonly database: IDBDatabase;
  /** Whether this tab holds the account's lock, and its writes have not stopped. */
  writes: boolean;
  /** Whether the database is still open: closed by a sign-out, the browser, or the scope. */
  open: boolean;
}

/**
 * The account's database's name, and its lock's. Note that IndexedDB names
 * a database by one string alone, so the account's id is joined to the
 * prefix here and nowhere else.
 */
function storeName(accountId: string): string {
  return `${STORE_PREFIX}:${accountId}`;
}

/** The account's held reads' database's name, under the store's own, so a sweep of the prefix finds it too. */
function heldStoreName(accountId: string): string {
  return `${storeName(accountId)}:held`;
}

/** The account's queues' database's name, under the store's own, so a sweep of the prefix finds it too. */
function queuesStoreName(accountId: string): string {
  return `${storeName(accountId)}:queues`;
}

/** Whether `name` is the database of a tab store, of any account. */
function isStoreName(name: string): boolean {
  return name.startsWith(`${STORE_PREFIX}:`);
}

/** `request`'s result, or its error. */
function requested<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Settles once `transaction` commits, or rejects with why it aborted. */
function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new DOMException("", "AbortError"));
  });
}

/**
 * Runs `step` in a transaction over `stores`, answering its result once the
 * transaction commits; a step that throws aborts it, so nothing it wrote
 * lands.
 */
async function inTransaction<T>(
  database: IDBDatabase,
  stores: readonly string[],
  mode: IDBTransactionMode,
  step: (transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  const transaction = database.transaction(stores, mode);
  const done = committed(transaction);
  // Note that an abort while the step still runs is answered through the step or the await below, so the early rejection is marked heard here.
  done.catch(() => undefined);

  try {
    const result = await step(transaction);
    await done;

    return result;
  } catch (cause) {
    // Note that a transaction already aborted throws on a second abort, and the first cause is the one to answer.
    try {
      transaction.abort();
    } catch {}

    await done.catch(() => undefined);
    throw cause;
  }
}

/** Every key `read` in `workspace` holds, in a range over `held` or its order index. */
function readRange(keyRange: typeof IDBKeyRange, read: string, workspace: string): IDBKeyRange {
  // Note that an array key sorts after every string and number, so `[read, workspace, []]` bounds every key under the pair.
  return keyRange.bound([read, workspace], [read, workspace, []]);
}

/** Creates the stores and indexes of a database made new. */
function upgraded(database: IDBDatabase): void {
  database.createObjectStore(STORE.ROW, { keyPath: ["kind", "key"] });
  const held = database.createObjectStore(STORE.HELD, { keyPath: ["read", "workspace", "key"] });
  held.createIndex(HELD_INDEX.ROW, ["kind", "key"]);
  held.createIndex(HELD_INDEX.ORDER, ["read", "workspace", "position"]);
  database.createObjectStore(STORE.CURSOR, { keyPath: ["read", "workspace"] });
  const meta = database.createObjectStore(STORE.META, { keyPath: "key" });
  // Note that the generation is written in the transaction that makes the store, so no tab ever opens it without one but where a build that keeps none made it.
  const generation: MetaRecord = { key: GENERATION_KEY, value: crypto.randomUUID() };
  meta.put(generation);
}

/** Creates the store and indexes of a held reads' database made new. */
function heldUpgraded(database: IDBDatabase): void {
  const heldRead = database.createObjectStore(HELD_READ_STORE, { keyPath: ["read", "key"] });
  heldRead.createIndex(HELD_READ_INDEX.READ_AGE, ["read", "at"]);
  heldRead.createIndex(HELD_READ_INDEX.AGE, ["at", "size"]);
  const gone = database.createObjectStore(HELD_GONE_STORE, { keyPath: ["read", "key"] });
  gone.createIndex(HELD_GONE_AGE, "at");
}

/** Creates the stores and index of a queues' database made new, each numbering its records in the order they are kept, as SQLite's `seq` does. */
function queuesUpgraded(database: IDBDatabase): void {
  const outbox = database.createObjectStore(QUEUE_STORE.OUTBOX, {
    keyPath: "seq",
    autoIncrement: true,
  });

  outbox.createIndex(OUTBOX_KEY_INDEX, "key", { unique: true });
  database.createObjectStore(QUEUE_STORE.REFUSED, { keyPath: "seq", autoIncrement: true });
  database.createObjectStore(QUEUE_STORE.META, { keyPath: "key" });
}

/** Opens `name` at `version`, creating it as `upgrade` makes it where it stands not. */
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

/** Writes every key `answer`'s read holds in order over what `held` holds of it, answering the keys it no longer holds. */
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

/** Writes `appended` after every key `answer`'s read holds, and lets go each key its answer deleted, answering those. */
async function appendedWritten(
  held: IDBObjectStore,
  range: IDBKeyRange,
  answer: KeptAnswer,
  appended: readonly string[],
): Promise<readonly string[]> {
  const workspace = answer.workspace ?? NO_WORKSPACE;

  for (const key of answer.deleted) held.delete([answer.read, workspace, key]);

  // Note that the last place is read after the deletes, as SQLite's `MAX` is, since requests in one transaction run in the order they were made.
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

/** Writes `answer` to `database` in one transaction: its rows, its held keys in order, the rows no read holds any more, and its cursor. */
function written(
  database: IDBDatabase,
  keyRange: typeof IDBKeyRange,
  answer: KeptAnswer,
): Promise<void> {
  const workspace = answer.workspace ?? NO_WORKSPACE;
  // Note that the JSON is made before the transaction opens, because a value JSON cannot hold throws here and should leave nothing half written.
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

    // Note that a key let go deletes its row only once no read holds it, because another read on the kind may stand on it still.
    const letGo = [...new Set([...answer.deleted, ...left])];

    const holders = await Promise.all(
      letGo.map((key) => requested(held.index(HELD_INDEX.ROW).count([answer.kind, key]))),
    );

    for (const [at, key] of letGo.entries()) if (holders[at] === 0) row.delete([answer.kind, key]);

    const record: CursorRecord = { read: answer.read, workspace, cursor };
    transaction.objectStore(STORE.CURSOR).put(record);
  });
}

/** What `database` holds of `name` at `hash`: its rows in held order and its cursor; none where it never answered or was kept at another hash. */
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

    // Note that each row's JSON is parsed by `JSON.parse` itself, as `local-rows.ts` parses SQLite's, since a load reads thousands of them.
    const rows = records.flatMap((record) =>
      record === undefined ? [] : [JSON.parse(record.row)],
    );

    return { rows, cursor: stored.cursor === null ? undefined : JSON.parse(stored.cursor) };
  });
}

/** Clears the kept lists where `database` was kept at a schema hash other than `hash`, and keeps `hash`, in one transaction. */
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

/** A `meta` record as a generation check reads it; one kept in another shape is none. */
const decodeMeta = Schema.decodeUnknownOption(
  Schema.Struct({ key: Schema.String, value: Schema.String }),
);

/** The rows' store's generation, kept new in one transaction where a build that keeps none made the store without one. */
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

/**
 * Clears the queues where they were kept beside a generation of the rows'
 * store other than `generation`, and keeps `generation`, in one
 * transaction. Note that a rows' store made again, by a sign-out of a build
 * that deletes it alone and the next sign-in, is a new generation, so the
 * last session's writes are let go here even where the tab that made it
 * again has not yet deleted the queues' store, or never will.
 */
function queuesGenerationKept(database: IDBDatabase, generation: string): Promise<void> {
  return inTransaction(database, QUEUE_STORES, "readwrite", async (transaction) => {
    const meta = transaction.objectStore(QUEUE_STORE.META);
    const stored = decodeMeta(await requested(meta.get(GENERATION_KEY)));

    if (Option.isSome(stored) && stored.value.value === generation) return;
    transaction.objectStore(QUEUE_STORE.OUTBOX).clear();
    transaction.objectStore(QUEUE_STORE.REFUSED).clear();
    const record: MetaRecord = { key: GENERATION_KEY, value: generation };
    meta.put(record);
  });
}

/** Every key and primary key of `index` over `range`, in its order, read without the records' values. */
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

/** An age index key, `[at, size]`, as `upgraded` made the index; none where a key is not one. */
const decodeAge = Schema.decodeUnknownOption(Schema.Tuple([Schema.Number, Schema.Number]));

/** What a write reads of a `heldGone` record: when and by which tab its key was let go. */
const decodeGone = Schema.decodeUnknownOption(
  Schema.Struct({ at: Schema.Number, tab: Schema.String }),
);

/** What a load reads of a `heldRead` record; one kept in another shape is none. */
const decodeLoaded = Schema.decodeUnknownOption(
  Schema.Struct({ version: Schema.Number, json: Schema.String }),
);

/**
 * Keeps `record` as the latest of its read in one transaction, letting go
 * of that read's answers past the newest `entries`, and of every read's
 * oldest past `HELD_KEPT_CHARACTERS`; one past `characters` lets go of its
 * key's instead, which would otherwise be drawn as though it were the
 * latest. A key let go for good keeps nothing unless `answeredSince` says
 * the answer came after it was let go, so a tab that held an answer from
 * before another tab's delete never lays it back, while one read again
 * once access comes back is kept, and the key is no longer gone. Note that it
 * is kept a millisecond past the newest kept where the clock reads no later,
 * so one kept in the same millisecond as another is still the newer and
 * never goes first.
 */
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

/** The JSON last kept under `read`'s `key` at `version`; none where none was or it was kept at another version. */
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

/** Deletes `read`'s answer kept under `key` and remembers the key as let go by `tab` at `at`, past the newest `HELD_GONE_KEPT`, in one transaction. */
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

/** Deletes `read`'s answer kept under `key`, remembering nothing of it, so an answer any tab keeps later is kept. */
function heldReadOutdated(
  database: IDBDatabase,
  { read, key }: { readonly read: string; readonly key: string },
): Promise<void> {
  return inTransaction(database, [HELD_READ_STORE], "readwrite", async (transaction) => {
    transaction.objectStore(HELD_READ_STORE).delete([read, key]);
  });
}

/** Runs `step` on the database, logging a failure rather than failing, since a held read runs on from the service without its kept answer. */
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

/**
 * The held reads' kept answers over `standing`: read and let go while it
 * and the rows' store (`rows`) stand open, by every tab of the account, and
 * written only while this tab writes. A write that fails is logged and left, as SQLite's is,
 * since each answer stands alone and the one before it still reads whole.
 * Note that any tab lets an answer go, because a thing deleted in a tab
 * that does not write must not be drawn from the store again, and a delete
 * lays no answer over another's as two writers would. The key it let go
 * keeps nothing more from a tab whose answer may be from before it: one
 * kept by the tab that let it go, whose read was refused and answered again,
 * or by a tab that loaded the key after it went, whose answer came after
 * the load, is kept, and anything else is not.
 */
function tabHeld(
  standing: Standing,
  rows: Standing,
  keyRange: typeof IDBKeyRange,
  tab: string,
): HeldKeptStore {
  // Note that the held reads stand only while the rows' store does, because the rows' store closing is a sign-out or a delete, after which no account data is kept.
  const open = () => standing.open && rows.open;
  const writes = () => standing.writes && open();
  /** When this tab last loaded each read's key, so an answer it keeps later is known to come after. */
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
    // Note that a newer answer passing a kept one by leaves no mark that the key went, unlike `forgotten`, so a later answer is kept by whichever tab writes.
    outdated: (name) =>
      open() ? heldTried(() => heldReadOutdated(standing.database, name), undefined) : Effect.void,
  };
}

/** What a restore reads of an `outbox` record; one kept in another shape, or whose input is no JSON, is none. */
const decodeOutbox = Schema.decodeUnknownOption(
  Schema.Struct({
    name: Schema.String,
    key: Schema.String,
    input: Schema.fromJsonString(Schema.Unknown),
    at: Schema.Number,
  }),
);

/** What a restore reads of a `refused` record; one kept in another shape, or whose entry is no JSON, is none. */
const decodeRefused = Schema.decodeUnknownOption(
  Schema.Struct({ entry: Schema.fromJsonString(Schema.Unknown) }),
);

/** A `refused` record's entry as its text, as a keep compares it; one kept in another shape is none. */
const decodeRefusedText = Schema.decodeUnknownOption(Schema.Struct({ entry: Schema.String }));

/** Every record `store` holds with its key, in key order. */
async function recordsOf(
  store: IDBObjectStore,
): Promise<readonly { readonly seq: IDBValidKey; readonly record: unknown }[]> {
  // Note that both reads walk the store in key order inside one transaction, so the keys and the records line up.
  const [seqs, records] = await Promise.all([
    requested(store.getAllKeys()),
    requested(store.getAll()),
  ]);

  return seqs.flatMap((seq, at) => (at < records.length ? [{ seq, record: records[at] }] : []));
}

/** Keeps `entry` behind every waiting write kept, unless one is kept under its key already, which keeps its first place as SQLite's `INSERT OR IGNORE` does, since the pool sends its waiting writes in the order first asked. */
async function outboxAdded(database: IDBDatabase, entry: QueuedEntry, at: number): Promise<void> {
  // Note that the JSON is made before the transaction opens, because an input JSON cannot hold throws here and should leave nothing written.
  const record: OutboxRecord = {
    name: entry.name,
    key: entry.key,
    input: JSON.stringify(entry.input),
    at,
  };

  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const kept = await requested(outbox.index(OUTBOX_KEY_INDEX).count(entry.key));

    if (kept === 0) outbox.add(record);
  });
}

/** Lets go of the waiting write kept under `key`, where one is. */
function outboxRemoved(database: IDBDatabase, key: string): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const seq = await requested(outbox.index(OUTBOX_KEY_INDEX).getKey(key));

    if (seq !== undefined) outbox.delete(seq);
  });
}

/** Every waiting write kept since `since`, oldest kept first, in one transaction that lets go of each kept before it, and of each kept in a shape this build does not read, so none is ever sent as something it is not or once the service has forgotten its key. */
function outboxRestored(database: IDBDatabase, since: number): Promise<readonly QueuedEntry[]> {
  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);

    return (await recordsOf(outbox)).flatMap(({ seq, record }) => {
      const entry = Option.filter(decodeOutbox(record), ({ at }) => at >= since);

      if (Option.isNone(entry)) outbox.delete(seq);

      return Option.match(entry, {
        onNone: () => [],
        onSome: ({ name, key, input }) => [{ name, key, input }],
      });
    });
  });
}

/** Keeps `entries` as the refused messages now in one transaction, letting go of those kept no more and keeping those new behind the rest, as SQLite's `keep` does. */
async function refusedWritten(database: IDBDatabase, entries: readonly unknown[]): Promise<void> {
  // Note that the JSON is made before the transaction opens, as an answer's is.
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

/** Every refused message kept, oldest kept first; one kept in a shape this build does not read is left out, and goes at the next keep. */
function refusedRestored(database: IDBDatabase): Promise<readonly unknown[]> {
  return inTransaction(database, [QUEUE_STORE.REFUSED], "readonly", async (transaction) => {
    const records = await requested(transaction.objectStore(QUEUE_STORE.REFUSED).getAll());

    return records.flatMap((record) =>
      Option.match(decodeRefused(record), { onNone: () => [], onSome: ({ entry }) => [entry] }),
    );
  });
}

/**
 * The account's two queues over `standing`, the database the writer alone
 * opens: kept and read back while it and the rows' store (`rows`) stand
 * open, as the held reads are, and none read back once either closed, so a
 * sign-out or a delete in another tab leaves nothing to lay back. A write
 * that fails is logged and left, as SQLite's is, since the pool runs on
 * without its store: a write not kept is held in memory as before, and one
 * not let go is laid back and sent again under its key, which the service
 * answers as written already.
 */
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
      added: (entry) =>
        Effect.flatMap(Clock.currentTimeMillis, (at) =>
          written(LOCAL_QUEUE.OUTBOX, () => outboxAdded(database, entry, at)),
        ),
      removed: (entry) => written(LOCAL_QUEUE.OUTBOX, () => outboxRemoved(database, entry.key)),
      restored: Effect.flatMap(Clock.currentTimeMillis, (now) =>
        read(LOCAL_QUEUE.OUTBOX, () => outboxRestored(database, now - OUTBOX_LAID_BACK_FOR_MS)),
      ),
    },
    refused: {
      keep: (entries) => written(LOCAL_QUEUE.REFUSED, () => refusedWritten(database, entries)),
      kept: read(LOCAL_QUEUE.REFUSED, () => refusedRestored(database)),
    },
  };
}

/**
 * Asks for `name`'s lock if no tab holds it, for as long as the caller's
 * scope stands: whether this tab was granted it.
 */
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

/** The pool's rows store over `standing`, writing only while this tab writes and reading while the database is open. */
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

/**
 * Deletes every account's store this browser keeps but `kept`'s: what a
 * sign-out from a page that runs no host (the admin dashboard) does, and
 * what an open does for every other account's. A delete that fails or
 * waits is left for the next, so this never fails.
 */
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

/**
 * `database` as it stands open for the caller's scope, written by this tab
 * where `writes`, running `gone` where another tab deletes it. Note that a
 * sign-out in another tab deletes the database under this one, which must
 * close for the delete to go on, and writes nothing more.
 */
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

/** Opens `name` at `version` as `upgrade` makes it, for the caller's scope, closing it as the scope closes. */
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

/** The tab's store of the account's kept reads in IndexedDB, as the host's local copy opens it at sign-in and deletes it at sign-out. */
export function webLocalStore({
  databases,
  keyRange,
  locks,
}: WebLocalStoreSeam): LocalStoreBackendSeam {
  return {
    keepsCollections: false,
    heldDrawnBehindExperiment: true,
    queuesKeptBehindExperiment: true,
    open: (accountId) =>
      Effect.gen(function* () {
        const name = storeName(accountId);
        const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });
        const hash = yield* keptRowsHash;
        // Note that the browser keeps only the store of the account signed in now, so one a session that ended with no tab open left behind goes at the next sign-in; its delete is not waited on, since a tab of that account still open lets it go only as it hears it.
        yield* Effect.sync(() => void forgetTabStores(databases, accountId));
        // Note that the lock is asked for before the database opens, so a tab writes only rows it loaded after it held the lock.
        const lock = yield* writerLock(locks, name);

        const heldName = heldStoreName(accountId);
        const queuesName = queuesStoreName(accountId);

        /** Deletes the databases kept beside the rows' store, as it goes. */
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

        // Note that an older build's sign-out deletes the rows' store alone, so the held reads and the queues go with it: at once where this tab stands open on it, and as the rows' store is made again where none did, so a previous session's writes are never laid back.
        const standing = yield* standingOver(database, lock.granted, () => void besideForgotten());

        if (made) yield* Effect.promise(besideForgotten);

        if (standing.writes) {
          yield* Effect.tryPromise({ try: () => hashKept(database, hash), catch: failed });
        }

        // Note that a held reads' database that will not open leaves them unkept, as they were before the tab kept any, rather than the rows with them, and that none opens once the rows' store was deleted under this tab, which would make it again.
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

        // Note that only the tab that writes opens the queues and lays back what they hold, because they hold its writes alone; one that will not open leaves its writes in memory, as they were before the tab kept any, none opens once the rows' store was deleted under this tab, and what they hold is let go where they were kept beside another generation of it.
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
          collections: Effect.undefined,
        };
      }),
    forget: (accountId) =>
      Effect.tryPromise({
        try: () =>
          Promise.all(
            [storeName(accountId), heldStoreName(accountId), queuesStoreName(accountId)].map(
              (name) => requested(databases.deleteDatabase(name)),
            ),
          ),
        catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
      }).pipe(Effect.asVoid),
  };
}
