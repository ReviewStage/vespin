import { PRODUCT_KEPT_OPEN_FAILURE } from "@repo/features/analytics";
import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type { KeptAnswer, KeptLoad, KeptName, QueuedEntry, RowsStore } from "@repo/sync";
import { Clock, Effect, Option, Schema } from "effect";
import { accountCollections, openAccountDatabase, queuesLeftBy } from "../account-database.js";
import {
  HELD_KEPT_CHARACTERS_A_SWEEP,
  HELD_KEPT_CHARACTERS_SWEPT_TO,
  type HeldKeptStore,
} from "../held-kept.js";
import type { HeldSwept } from "../held-read-sweep.js";
import { keptInMemoryCounted, keptOpenFailureOf, keptUnopenedCounted } from "../kept-openings.js";
import {
  KEEPS_INBOX,
  keepsInboxOf,
  type LocalQueues,
  type LocalStoreBackendSeam,
} from "../local-copy.js";
import {
  KEPT_ROWS_GENERATION_VALUE,
  type KeptKinds,
  keepsInboxWords,
  keepsNoKind,
  keptRowStands,
  keptRowsBroken,
  keptRowsHash,
  LocalDatabaseFailed,
  META_KEY,
} from "../local-database.js";
import { LOCAL_QUEUE, type LocalQueue, LocalQueueReadFailed } from "../local-queues.js";
import { metaIn } from "../local-tables.js";
import {
  HELD_STORE,
  LOCK_ASK,
  type LockAsk,
  type StorageTelemetry,
  storageTelemetry,
  TAB_STORE,
  type TabStore,
} from "../storage-telemetry.js";
import {
  DATABASE_VERSION,
  type DraftRecord,
  GENERATION_KEY,
  HELD_DATABASE_VERSION,
  HELD_GONE_AGE,
  HELD_GONE_KEPT,
  HELD_GONE_STORE,
  HELD_INDEX,
  HELD_READ_INDEX,
  HELD_READ_STORE,
  heldStoreName,
  heldUpgraded,
  inTransaction,
  isStoreName,
  type MetaRecord,
  OUTBOX_KEY_INDEX,
  type OutboxRecord,
  opened,
  QUEUE_STORE,
  QUEUE_STORES,
  QUEUES_DATABASE_VERSION,
  queuesStoreName,
  queuesUpgraded,
  type RefusedRecord,
  requested,
  STORE,
  storeName,
  type TabDatabase,
  upgraded,
} from "./tab-databases.js";
import { queuesTaken, tabStoresLeft } from "./tab-stores-left.js";
import {
  type AccountFiles,
  accountFilesOn,
  type CollectionsDisk,
  earlyForgone,
  forgetAccountFolders,
  WEB_HELD_ROWS,
  type WhileUnheld,
  webKeptCollections,
} from "./web-kept-collections.js";

const HELD_STORES = [HELD_READ_STORE, HELD_GONE_STORE];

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
  telemetry?: StorageTelemetry,
): Promise<boolean> {
  if (locks === undefined) return false;
  const asked = performance.now();
  const { held = [] } = await locks.query();
  telemetry?.lockWaited(LOCK_ASK.EARLY, performance.now() - asked);

  return !held.some((lock) => lock.name === storeName(accountId));
}

export interface WebLocalStoreSeam {
  readonly databases: IDBFactory;
  readonly keyRange: typeof IDBKeyRange;
  readonly locks: TabLocks | undefined;
  readonly kept?: KeptKinds;
  readonly disk?: CollectionsDisk | undefined;
  readonly accountDatabase?: boolean;
}

interface Standing {
  readonly database: TabDatabase;
  writes: boolean;
  open: boolean;
}

function readRange(keyRange: typeof IDBKeyRange, read: string, workspace: string): IDBKeyRange {
  return keyRange.bound([read, workspace], [read, workspace, []]);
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
  database: TabDatabase,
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
  database: TabDatabase,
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

function metaRead(database: TabDatabase, store: string): Promise<ReadonlyMap<string, string>> {
  return inTransaction(database, [store], "readonly", async (transaction) =>
    metaIn(await requested(transaction.objectStore(store).getAll())),
  );
}

async function hashKept(database: TabDatabase, hash: string): Promise<void> {
  const stored = await metaRead(database, STORE.META);
  const generation = stored.get(META_KEY.ROWS_GENERATION);
  const hashStands = stored.get(META_KEY.SCHEMA_HASH) === hash;

  if (hashStands && generation === KEPT_ROWS_GENERATION_VALUE) return;

  return inTransaction(database, LOAD_STORES, "readwrite", async (transaction) => {
    const meta = transaction.objectStore(STORE.META);

    if (keptRowsBroken(generation)) {
      for (const store of ANSWER_STORES) transaction.objectStore(store).clear();
    } else if (!hashStands) {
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

async function generationKept(database: TabDatabase): Promise<string> {
  const stored = (await metaRead(database, STORE.META)).get(GENERATION_KEY);

  if (stored !== undefined) return stored;

  return inTransaction(database, [STORE.META], "readwrite", async (transaction) => {
    const record: MetaRecord = { key: GENERATION_KEY, value: crypto.randomUUID() };
    transaction.objectStore(STORE.META).put(record);

    return record.value;
  });
}

async function queuesGenerationKept(database: TabDatabase, generation: string): Promise<void> {
  const stored = await metaRead(database, QUEUE_STORE.META);

  if (stored.get(GENERATION_KEY) === generation) return;

  return inTransaction(database, QUEUE_STORES, "readwrite", async (transaction) => {
    transaction.objectStore(QUEUE_STORE.OUTBOX).clear();
    transaction.objectStore(QUEUE_STORE.REFUSED).clear();
    transaction.objectStore(QUEUE_STORE.DRAFT).clear();
    const record: MetaRecord = { key: GENERATION_KEY, value: generation };
    transaction.objectStore(QUEUE_STORE.META).put(record);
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

async function heldReadWritten(
  database: TabDatabase,
  keyRange: typeof IDBKeyRange,
  record: HeldReadRecord,
  bound: { readonly entries: number; readonly characters: number },
  answeredSince: (gone: { readonly at: number; readonly tab: string }) => boolean,
  sweepsAfter: (size: number) => boolean,
): Promise<HeldSwept | undefined> {
  let sweep: { readonly started: number; characters: number; evicted: number } | undefined;

  await inTransaction(database, HELD_STORES, "readwrite", async (transaction) => {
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

    if (!sweepsAfter(record.size)) return;

    const sweeping = { started: performance.now(), characters: 0, evicted: 0 };
    sweep = sweeping;

    for (const { key, primaryKey } of (await indexKeys(age, null)).toReversed()) {
      sweeping.characters += Option.match(decodeAge(key), {
        onNone: () => 0,
        onSome: ([, size]) => size,
      });

      if (sweeping.characters <= HELD_KEPT_CHARACTERS_SWEPT_TO) continue;
      store.delete(primaryKey);
      sweeping.evicted += 1;
    }
  });

  if (sweep === undefined) return undefined;
  const { started, characters, evicted } = sweep;

  return { milliseconds: performance.now() - started, characters, evicted };
}

function heldReadLoaded(
  database: TabDatabase,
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
  database: TabDatabase,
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
  let unswept = HELD_KEPT_CHARACTERS_A_SWEEP;

  const sweepsAfter = (size: number) => {
    unswept += size;
    const sweeps = unswept > HELD_KEPT_CHARACTERS_A_SWEEP;

    if (sweeps) unswept = 0;

    return sweeps;
  };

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
          () =>
            heldReadWritten(
              standing.database,
              keyRange,
              record,
              bound,
              answeredSince,
              sweepsAfter,
            ).then(
              (swept) => {
                if (swept !== undefined)
                  standing.database.telemetry.heldSwept(HELD_STORE.TAB, swept);
              },
              (cause) => {
                unswept = HELD_KEPT_CHARACTERS_A_SWEEP;
                throw cause;
              },
            ),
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

async function outboxAdded(database: TabDatabase, entry: QueuedEntry): Promise<void> {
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

function outboxRemoved(database: TabDatabase, key: string): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const seq = await requested(outbox.index(OUTBOX_KEY_INDEX).getKey(key));

    if (seq !== undefined) outbox.delete(seq);
  });
}

function outboxReplaced(database: TabDatabase, entry: QueuedEntry): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.OUTBOX], "readwrite", async (transaction) => {
    const outbox = transaction.objectStore(QUEUE_STORE.OUTBOX);
    const seq = await requested(outbox.index(OUTBOX_KEY_INDEX).getKey(entry.key));

    if (seq === undefined) return;
    const record = await requested(outbox.get(seq));

    if (record !== undefined) outbox.put({ ...record, input: JSON.stringify(entry.input) });
  });
}

function outboxRestored(database: TabDatabase): Promise<readonly QueuedEntry[]> {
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

async function refusedWritten(database: TabDatabase, entries: readonly unknown[]): Promise<void> {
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

function refusedRestored(database: TabDatabase): Promise<readonly unknown[]> {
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

function draftKept(database: TabDatabase, task: string, json: string): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.DRAFT], "readwrite", async (transaction) => {
    const record: DraftRecord = { task, draft: json };
    transaction.objectStore(QUEUE_STORE.DRAFT).put(record);
  });
}

function draftSettled(database: TabDatabase, task: string): Promise<void> {
  return inTransaction(database, [QUEUE_STORE.DRAFT], "readwrite", async (transaction) => {
    transaction.objectStore(QUEUE_STORE.DRAFT).delete(task);
  });
}

function draftsRestored(database: TabDatabase): Promise<readonly unknown[]> {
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

function requestedLock(
  locks: TabLocks,
  name: string,
  ask: LockAsk,
  telemetry: StorageTelemetry,
  granted: (lock: Lock | null) => Promise<void> | undefined,
): Promise<void> {
  const asked = performance.now();

  return locks.request(name, { ifAvailable: true }, (lock) => {
    telemetry.lockWaited(ask, performance.now() - asked);

    return granted(lock);
  });
}

function whileUnheld(locks: TabLocks | undefined, telemetry: StorageTelemetry): WhileUnheld {
  return async (accountId, remove) => {
    if (locks === undefined) return remove();

    await requestedLock(locks, storeName(accountId), LOCK_ASK.FORGET, telemetry, (lock) =>
      lock === null ? undefined : remove(),
    );
  };
}

interface WriterLock {
  readonly granted: boolean;
  readonly heldElsewhere: boolean;
  readonly release: () => void;
}

function writerLock(locks: TabLocks | undefined, name: string, telemetry: StorageTelemetry) {
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<WriterLock>((resolve) => {
          const held = Promise.withResolvers<void>();
          const release = () => held.resolve();

          const ungranted = () => resolve({ granted: false, heldElsewhere: false, release });

          if (locks === undefined) return ungranted();

          requestedLock(locks, name, LOCK_ASK.WRITER, telemetry, (lock) => {
            resolve({ granted: lock !== null, heldElsewhere: lock === null, release });

            return lock === null ? undefined : held.promise;
          }).catch(ungranted);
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

function standingOver(database: TabDatabase, writes: boolean, gone: () => void = () => undefined) {
  return Effect.gen(function* () {
    const standing: Standing = { database, writes, open: true };

    const { connection } = database;

    connection.onversionchange = (event) => {
      standing.open = false;
      connection.close();

      if (event.newVersion === null) gone();
    };

    connection.onclose = () => {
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
  store: TabStore,
  telemetry: StorageTelemetry,
) {
  return Effect.acquireRelease(
    Effect.tryPromise(() => opened(databases, name, version, upgrade, store, telemetry)),
    ({ connection }) => Effect.sync(() => connection.close()),
  );
}

const QUEUES_LEFT_UNREAD = "web.localStore.queuesLeftUnread";

const ACCOUNT_UNOPENED = "web.localStore.accountUnopened";

const accountOpened = (
  databases: IDBFactory,
  files: AccountFiles,
  accountId: string,
  telemetry: StorageTelemetry,
) =>
  openAccountDatabase(accountId, {
    open: files.open,
    setAside: files.removed,
    earlier: tabStoresLeft(databases, files, accountId, telemetry),
  }).pipe(
    Effect.tapError((failure) => keptUnopenedCounted(keptOpenFailureOf(failure))),
    Effect.catch((failure) =>
      Effect.as(
        reportUnexpected(ACCOUNT_UNOPENED, { cause: failureKind(failure.cause) }, failure.cause),
        undefined,
      ),
    ),
  );

const queuesTakenBack = Effect.fnUntraced(function* (
  database: TabDatabase,
  files: AccountFiles,
  accountTried: boolean,
) {
  if (!(yield* Effect.tryPromise(() => files.stands()))) return;
  yield* Effect.tryPromise(files.tabQueuesUsed.mark);

  const left = accountTried
    ? undefined
    : yield* Effect.tryPromise(() => queuesLeftBy(files.open)).pipe(
        Effect.catch((failure) =>
          Effect.as(
            reportUnexpected(QUEUES_LEFT_UNREAD, { cause: failureKind(failure) }, failure),
            undefined,
          ),
        ),
      );

  const now = yield* Clock.currentTimeMillis;

  yield* Effect.tryPromise(() => queuesTaken(database, left, now));
});

export function webLocalStore({
  databases,
  keyRange,
  locks,
  kept = new Set(),
  disk,
  accountDatabase = false,
}: WebLocalStoreSeam): LocalStoreBackendSeam {
  return {
    keepsInbox: disk === undefined ? KEEPS_INBOX.NEVER : keepsInboxOf(kept),
    keepsOnDisk: Effect.succeed(disk !== undefined),
    open: (accountId) =>
      Effect.gen(function* () {
        const name = storeName(accountId);
        const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });
        const hash = yield* keptRowsHash;
        const telemetry = yield* storageTelemetry;
        yield* Effect.sync(() => void forgetTabStores(databases, accountId));
        yield* Effect.forkScoped(
          Effect.andThen(
            earlyForgone(disk, accountId),
            Effect.ignore(
              Effect.tryPromise(() =>
                forgetAccountFolders(
                  disk,
                  (other) => other !== accountId,
                  whileUnheld(locks, telemetry),
                ),
              ),
            ),
          ),
        );
        const lock = yield* writerLock(locks, name, telemetry);

        if (!lock.granted) yield* Effect.forkScoped(earlyForgone(disk));

        const files = lock.granted ? accountFilesOn(disk, accountId, telemetry) : undefined;

        if (accountDatabase && files !== undefined) {
          const account = yield* accountOpened(databases, files, accountId, telemetry);

          if (account !== undefined) {
            yield* Effect.sync(() => disk?.early?.remembered(accountId, keepsInboxWords(kept)));

            return {
              ...account,
              collections: accountCollections(
                account,
                { kept, heldRows: WEB_HELD_ROWS },
                accountId,
              ),
            };
          }
        }

        const heldName = heldStoreName(accountId);
        const queuesName = queuesStoreName(accountId);

        const besideForgotten = () =>
          Promise.all(
            [heldName, queuesName].map((beside) =>
              requested(databases.deleteDatabase(beside)).catch(() => undefined),
            ),
          );

        let made = false;

        const database = yield* openedFor(
          databases,
          name,
          DATABASE_VERSION,
          (fresh) => {
            made = true;
            upgraded(fresh);
          },
          TAB_STORE.ROWS,
          telemetry,
        ).pipe(Effect.mapError((failure) => failed(failure.cause)));

        const standing = yield* standingOver(database, lock.granted, () => void besideForgotten());

        if (made) yield* Effect.promise(besideForgotten);

        const rowsHashed = standing.writes
          ? Effect.tryPromise({ try: () => hashKept(database, hash), catch: failed })
          : Effect.void;

        const heldOpened = !standing.open
          ? Effect.undefined
          : openedFor(
              databases,
              heldName,
              HELD_DATABASE_VERSION,
              heldUpgraded,
              TAB_STORE.HELD,
              telemetry,
            ).pipe(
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

        const queuesOpened =
          !standing.writes || !standing.open
            ? Effect.undefined
            : Effect.tryPromise(() => generationKept(database)).pipe(
                Effect.flatMap((generation) =>
                  openedFor(
                    databases,
                    queuesName,
                    QUEUES_DATABASE_VERSION,
                    queuesUpgraded,
                    TAB_STORE.QUEUES,
                    telemetry,
                  ).pipe(
                    Effect.flatMap((opened) => standingOver(opened, lock.granted)),
                    Effect.tap((queuesStanding) =>
                      Effect.tryPromise(() =>
                        queuesGenerationKept(queuesStanding.database, generation),
                      ),
                    ),
                    Effect.tap(({ database: kept }) =>
                      files === undefined
                        ? Effect.void
                        : queuesTakenBack(kept, files, accountDatabase),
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

        const [, held, queues] = yield* Effect.all([rowsHashed, heldOpened, queuesOpened], {
          concurrency: "unbounded",
        });

        return {
          rows: tabRows(standing, keyRange, hash),
          held,
          queues,
          collections: lock.granted
            ? webKeptCollections(disk, kept, accountId)
            : keepsNoKind(kept)
              ? Effect.undefined
              : Effect.as(
                  keptInMemoryCounted(
                    lock.heldElsewhere
                      ? PRODUCT_KEPT_OPEN_FAILURE.LOCK_HELD
                      : PRODUCT_KEPT_OPEN_FAILURE.OTHER,
                  ),
                  undefined,
                ),
        };
      }),
    forget: (accountId) =>
      Effect.flatMap(storageTelemetry, (telemetry) =>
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
                  whileUnheld(locks, telemetry),
                ),
              ]),
            catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
          }),
        ),
      ).pipe(Effect.asVoid),
  };
}
