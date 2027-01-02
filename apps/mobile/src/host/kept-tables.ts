import type { PlacedInboxRow } from "@repo/host/inbox-collections";
import type { ThreadMessage } from "@repo/host/inbox-messages";
import { collectionKeptOn, type PersistenceAdapter } from "@repo/host/kept-sqlite";
import { messageSaid } from "@repo/host/kept-words";
import type { KeptInTables, KeptReadNow } from "@repo/host/local-database";
import {
  type InvalidationBus,
  invalidationBus,
  type KeepCollection,
  type StoredKind,
} from "@repo/sync";
import {
  ENTITY_KIND,
  type EntityRows,
  type EntityWriteBatch,
  INBOX_SEARCH_SCOPE_ID,
  INBOX_THREAD_VIEWPORT,
} from "@repo/sync/store-contract";
import { Array as Arr, Effect, Schema } from "effect";
import type { SyncedTables } from "./account-sqlite.js";
import { type StoredRow, storedRow, subsetRows, windowRead } from "./kept-reads.js";
import { type SqliteRowStore, sqliteQueryEngine, sqliteRowStore } from "./sqlite-row-store.js";
import {
  CHAT_KINDS,
  INBOX_MESSAGES,
  INBOX_THREADS,
  TASK_KINDS,
  type TableKind,
} from "./table-kinds.js";

type CommittedTx = Parameters<PersistenceAdapter["applyCommittedTx"]>[1];

type KeptRow = TableRows[TableKind["kind"]];

interface TableRows extends EntityRows {
  readonly inbox_thread: PlacedInboxRow;
  readonly inbox_message: ThreadMessage;
}

const INBOX_WORDS = {};

const NO_COLUMNS = () => ({});

const CURSORS =
  "SELECT read, workspace, cursor FROM sync_cursors WHERE read IN (SELECT value FROM json_each(?)) AND table_name = ?";

function tableStore(
  database: SyncedTables,
  bus: Pick<InvalidationBus, "emit">,
): SqliteRowStore<TableRows> {
  return sqliteRowStore<TableRows>({
    database,
    bus,
    kinds: {
      turn: {},
      message: {},
      plan: {},
      agent: {},
      manager_thread: {},
      transcript_head: {},
      inbox_thread: {},
      inbox_message: INBOX_WORDS,
      task_record: {},
      comment_thread: {},
      page: {},
      revision: {},
    },
    hostColumns: {
      turn: NO_COLUMNS,
      message: NO_COLUMNS,
      plan: NO_COLUMNS,
      agent: NO_COLUMNS,
      manager_thread: NO_COLUMNS,
      transcript_head: NO_COLUMNS,
      inbox_thread: NO_COLUMNS,
      inbox_message: (message) => ({ words: messageSaid(message) }),
      task_record: NO_COLUMNS,
      comment_thread: NO_COLUMNS,
      page: NO_COLUMNS,
      revision: NO_COLUMNS,
    },
  });
}

function changedIn({ mutations }: CommittedTx) {
  const upserts = new Map<string, KeptRow>();
  const deletes = new Set<string>();

  for (const mutation of mutations) {
    const id = String(mutation.key);

    if (mutation.type === "delete") {
      upserts.delete(id);
      deletes.add(id);
    } else {
      // SAFETY: the pool decodes a kept kind's rows before it writes them to that kind's collection.
      upserts.set(id, mutation.value as StoredRow & KeptRow);
      deletes.delete(id);
    }
  }

  return { upserts, deletes };
}

const decodeMark = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));

function cursorsIn({ collectionMetadataMutations = [] }: CommittedTx) {
  return collectionMetadataMutations.flatMap((mark) =>
    mark.type === "set"
      ? Object.entries(decodeMark(mark.value)).flatMap(([workspace, cursor]) =>
          cursor === undefined
            ? []
            : [{ read: mark.key, workspace, value: JSON.stringify(cursor) }],
        )
      : [],
  );
}

function tableAdapter(
  kind: TableKind,
  { read }: SyncedTables,
  store: SqliteRowStore<TableRows>,
): PersistenceAdapter {
  let last: Promise<unknown> = Promise.resolve();
  let position = { latestTerm: 0, latestSeq: 0, latestRowVersion: 0 };

  const inTurn = <A>(step: () => Promise<A>): Promise<A> => {
    const next = last.then(step, step);
    last = next.catch(() => undefined);

    return next;
  };

  const keyed = (rows: readonly StoredRow[]) =>
    rows.map((value) => ({ key: String(value.id), value }));

  const marks = async () => {
    if (kind.reads.length === 0) return [];
    const cursors = await read(CURSORS, [JSON.stringify(kind.reads), kind.table]);

    return Object.entries(Arr.groupBy(cursors, (cursor) => String(cursor.read))).map(
      ([key, moved]) => ({
        key,
        value: Object.fromEntries(
          moved.map(({ workspace, cursor }) => [String(workspace), JSON.parse(String(cursor))]),
        ),
      }),
    );
  };

  const rowsAt = async (keys: readonly (string | number)[] | undefined) => {
    if (keys?.length === 0) return [];

    const among = keys === undefined ? "" : " WHERE id IN (SELECT value FROM json_each(?))";

    const rows = await read(
      `SELECT payload FROM ${kind.table}${among}`,
      keys === undefined ? [] : [JSON.stringify(keys)],
    );

    return rows.map(storedRow);
  };

  const batch = (change: {
    readonly upserts: readonly KeptRow[];
    readonly deletes: readonly string[];
    readonly cursor?: ReturnType<typeof cursorsIn>[number];
  }) =>
    // SAFETY: the pool keeps each kind's own rows in its own collection, which `kind` names.
    ({ kind: kind.kind, ...change }) as EntityWriteBatch<TableRows>;

  return {
    loadSubset: (_, options) => inTurn(async () => keyed(await subsetRows(kind, options, read))),
    loadResumeSnapshot: (_, { includeRows = true, rowKeys } = {}) =>
      inTurn(async () => ({
        rows: includeRows ? keyed(await rowsAt(rowKeys)) : [],
        collectionMetadata: await marks(),
        ...position,
        resetEpoch: 0,
      })),
    loadCollectionMetadata: () => inTurn(marks),
    applyCommittedTx: (_, tx) =>
      inTurn(async () => {
        const { upserts, deletes } = changedIn(tx);

        if (tx.truncate === true) {
          for (const { id } of await read(`SELECT id FROM ${kind.table}`, [])) {
            if (!upserts.has(String(id))) deletes.add(String(id));
          }
        }

        await Effect.runPromise(
          store.commit([
            batch({ upserts: [...upserts.values()], deletes: [...deletes] }),
            ...cursorsIn(tx).map((cursor) => batch({ upserts: [], deletes: [], cursor })),
          ]),
        );

        position = { latestTerm: tx.term, latestSeq: tx.seq, latestRowVersion: tx.rowVersion };
      }),
    ensureIndex: () => Promise.resolve(),
  };
}

export function keptInTables(tables: SyncedTables, readNow: KeptReadNow): KeptInTables {
  const bus = invalidationBus();
  const store = tableStore(tables, bus);
  const engine = sqliteQueryEngine<TableRows>(tables);

  const kept = new Map<string, { readonly kind: TableKind; readonly keep: KeepCollection }>(
    [...CHAT_KINDS, INBOX_THREADS, INBOX_MESSAGES, ...TASK_KINDS].map((kind) => [
      kind.stored.name,
      { kind, keep: collectionKeptOn(kind.stored, tableAdapter(kind, tables, store)) },
    ]),
  );

  return {
    keep: ({ name }: StoredKind) => kept.get(name)?.keep,
    rowsNow: ({ name }, window) => {
      const kind = kept.get(name)?.kind;
      const asked = kind && windowRead(kind, window);

      return asked && readNow(asked.sql, asked.params)?.map(storedRow);
    },
    words: {
      replaced: () => Promise.resolve(),
      rewritten: () => Promise.resolve(),
      threadsSaying: (tokens) => Effect.runPromise(engine.threadsSaying(tokens)),
      movedWithRows: (listener) =>
        bus.subscribe([{ kind: INBOX_WORDS, scopeId: INBOX_SEARCH_SCOPE_ID }], listener),
    },
    inboxThreads: (after, limit) =>
      Effect.runPromise(
        engine.viewport({
          kind: ENTITY_KIND.INBOX_THREAD,
          where: { by: INBOX_THREAD_VIEWPORT.WHOLE },
          limit,
          after,
        }),
      ),
  };
}
