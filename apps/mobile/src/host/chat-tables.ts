import { collectionKeptOn, type PersistenceAdapter } from "@repo/host/kept-sqlite";
import type { KeptInTables, KeptReadNow } from "@repo/host/local-database";
import type { KeepCollection, StoredKind } from "@repo/sync";
import type { EntityRows, EntityWriteBatch } from "@repo/sync/store-contract";
import { Effect, Schema } from "effect";
import type { SyncedTables } from "./account-sqlite.js";
import { CHAT_KINDS, type ChatKind } from "./chat-carried.js";
import { type StoredRow, storedRow, subsetRows, windowRead } from "./chat-reads.js";
import { type SqliteRowStore, sqliteRowStore } from "./sqlite-row-store.js";

type CommittedTx = Parameters<PersistenceAdapter["applyCommittedTx"]>[1];

type ChatRow = EntityRows[ChatKind["kind"]];

const NO_COLUMNS = () => ({});

const CURSORS = "SELECT workspace, cursor FROM sync_cursors WHERE read = ?";

function chatStore(database: SyncedTables): SqliteRowStore<EntityRows> {
  return sqliteRowStore<EntityRows>({
    database,
    bus: { emit: () => undefined },
    kinds: {
      turn: {},
      message: {},
      plan: {},
      agent: {},
      manager_thread: {},
      transcript_head: {},
      inbox_thread: {},
      inbox_message: {},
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
      inbox_message: () => ({ words: "" }),
      task_record: NO_COLUMNS,
      comment_thread: NO_COLUMNS,
      page: NO_COLUMNS,
      revision: NO_COLUMNS,
    },
  });
}

function changedIn({ mutations }: CommittedTx) {
  const upserts = new Map<string, ChatRow>();
  const deletes = new Set<string>();

  for (const mutation of mutations) {
    const id = String(mutation.key);

    if (mutation.type === "delete") {
      upserts.delete(id);
      deletes.add(id);
    } else {
      // SAFETY: the pool decodes a chat kind's rows before it writes them to that kind's collection.
      upserts.set(id, mutation.value as StoredRow & ChatRow);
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

function chatAdapter(
  chat: ChatKind,
  { read }: SyncedTables,
  store: SqliteRowStore<EntityRows>,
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
    const cursors = await read(CURSORS, [chat.read]);

    if (cursors.length === 0) return [];

    const value = Object.fromEntries(
      cursors.map(({ workspace, cursor }) => [String(workspace), JSON.parse(String(cursor))]),
    );

    return [{ key: chat.read, value }];
  };

  const rowsAt = async (keys: readonly (string | number)[] | undefined) => {
    if (keys?.length === 0) return [];

    const among = keys === undefined ? "" : " WHERE id IN (SELECT value FROM json_each(?))";

    const rows = await read(
      `SELECT payload FROM ${chat.table}${among}`,
      keys === undefined ? [] : [JSON.stringify(keys)],
    );

    return rows.map(storedRow);
  };

  const batch = (change: {
    readonly upserts: readonly ChatRow[];
    readonly deletes: readonly string[];
    readonly cursor?: ReturnType<typeof cursorsIn>[number];
  }) =>
    // SAFETY: the pool keeps each kind's own rows in its own collection, which `chat` names.
    ({ kind: chat.kind, ...change }) as EntityWriteBatch<EntityRows>;

  return {
    loadSubset: (_, options) => inTurn(async () => keyed(await subsetRows(chat, options, read))),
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
          for (const { id } of await read(`SELECT id FROM ${chat.table}`, [])) {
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

export function chatInTables(tables: SyncedTables, readNow: KeptReadNow): KeptInTables {
  const store = chatStore(tables);

  const kept = new Map<string, { readonly chat: ChatKind; readonly keep: KeepCollection }>(
    CHAT_KINDS.map((chat) => [
      chat.stored.name,
      { chat, keep: collectionKeptOn(chat.stored, chatAdapter(chat, tables, store)) },
    ]),
  );

  return {
    keep: ({ name }: StoredKind) => kept.get(name)?.keep,
    rowsNow: ({ name }, window) => {
      const chat = kept.get(name)?.chat;
      const asked = chat && windowRead(chat, window);

      return asked && readNow(asked.sql, asked.params)?.map(storedRow);
    },
  };
}
