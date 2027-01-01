import { INBOX_KEPT_WORDS_MOST_TOKENS } from "@repo/wire/inbox";
import { Effect } from "effect";
import {
  ENTITY_KIND,
  type EntityKind,
  type EntityRows,
  type KindWriteBatch,
  type QueryEngine,
  type RowStore,
  replacedBy,
  type SyncCursor,
  type SyncCursorName,
  scopeHolds,
  UNSEQUENCED,
  type ViewportKind,
  type ViewportQuery,
  type ViewportResult,
  viewportCursorOf,
  viewportPredicate,
  viewportSort,
} from "./store-contract.js";

interface TakenRow<Row> {
  readonly row: Row;
  readonly takenAt: bigint | undefined;
}

type Tables<Rows extends EntityRows> = {
  readonly [Kind in EntityKind]: Map<string, TakenRow<Rows[Kind]>>;
};

export interface MemoryRowStore<Rows extends EntityRows> extends RowStore<Rows, never> {
  readonly rowsOf: <Kind extends EntityKind>(kind: Kind) => readonly Rows[Kind][];
}

function takenLater<Row>(held: TakenRow<Row> | undefined, takenAt: bigint | undefined): boolean {
  return takenAt !== undefined && held?.takenAt !== undefined && held.takenAt > takenAt;
}

function cursorKey({ read, workspace }: SyncCursorName): string {
  return JSON.stringify([read, workspace]);
}

export function memoryRowStore<Rows extends EntityRows>(): MemoryRowStore<Rows> {
  const tables: Tables<Rows> = {
    turn: new Map(),
    message: new Map(),
    plan: new Map(),
    agent: new Map(),
    manager_thread: new Map(),
    transcript_head: new Map(),
    inbox_thread: new Map(),
    inbox_message: new Map(),
    task_record: new Map(),
    comment_thread: new Map(),
    page: new Map(),
    revision: new Map(),
  };

  const cursors = new Map<string, string>();

  const moveCursor = (cursor: SyncCursor | undefined) => {
    if (cursor !== undefined) cursors.set(cursorKey(cursor), cursor.value);
  };

  const dropReplaced = (upserted: readonly string[]) => {
    const written = upserted.flatMap((id) => tables.message.get(id)?.row ?? []);
    const held = Array.from(tables.message.values(), ({ row }) => row);

    for (const row of written) {
      for (const other of held) {
        if (replacedBy(other, row)) tables.message.delete(other.id);

        if (replacedBy(row, other)) tables.message.delete(row.id);
      }
    }
  };

  const write = <Kind extends EntityKind>(batch: KindWriteBatch<Rows, Kind>) => {
    const { takenAt } = batch;
    const table = tables[batch.kind];

    for (const row of batch.upserts) {
      const held = table.get(row.id);

      if (!takenLater(held, takenAt)) {
        table.set(row.id, { row, takenAt: takenAt ?? held?.takenAt });
      }
    }

    for (const key of batch.deletes) {
      if (!takenLater(table.get(key), takenAt)) table.delete(key);
    }

    if (batch.kind === ENTITY_KIND.MESSAGE) dropReplaced(batch.upserts.map((row) => row.id));
    moveCursor(batch.cursor);
  };

  return {
    rowsOf: (kind) => Array.from(tables[kind].values(), ({ row }) => row),
    getByKeys: (kind, keys) =>
      Effect.sync(() => {
        const table = tables[kind];

        return new Map(
          keys.flatMap((key) => {
            const held = table.get(key);

            return held === undefined ? [] : [[key, held.row] as const];
          }),
        );
      }),
    commit: (batches) =>
      Effect.sync(() => {
        for (const batch of batches) write(batch);
      }),
    replaceScope: ({ scope, rows, takenAt, cursor }) =>
      Effect.sync(() => {
        const answered = new Set(rows.map((row) => row.id));

        const deletes = Array.from(tables[scope.kind].values()).flatMap(({ row }) =>
          row.seq !== UNSEQUENCED && scopeHolds(scope, row) && !answered.has(row.id)
            ? [row.id]
            : [],
        );

        write({ kind: scope.kind, upserts: rows, deletes, takenAt, cursor });
      }),
    getCursor: (name) => Effect.sync(() => cursors.get(cursorKey(name))),
    reset: Effect.sync(() => {
      for (const table of Object.values(tables)) table.clear();
      cursors.clear();
    }),
  };
}

export type MemoryQueryEngine<Rows extends EntityRows> = QueryEngine<Rows, never>;

export function memoryQueryEngine<Rows extends EntityRows>(
  store: Pick<MemoryRowStore<Rows>, "rowsOf">,
  wordsOf: (message: Rows["inbox_message"]) => string,
): MemoryQueryEngine<Rows> {
  return {
    viewport: <Kind extends ViewportKind>(query: ViewportQuery<Kind>) =>
      Effect.sync((): ViewportResult<Rows[Kind]> => {
        const found = store
          .rowsOf(query.kind)
          .filter(viewportPredicate(query))
          .sort(viewportSort(query.kind));

        const rows = found.slice(0, query.limit);
        const last = rows.at(-1);

        return last === undefined || found.length === rows.length
          ? { rows, hasMore: false, nextCursor: undefined }
          : { rows, hasMore: true, nextCursor: viewportCursorOf(query.kind, last) };
      }),
    count: (scope) =>
      Effect.sync(() => store.rowsOf(scope.kind).filter((row) => scopeHolds(scope, row)).length),
    threadsSaying: (typed) =>
      Effect.sync(() => {
        const tokens = typed.slice(0, INBOX_KEPT_WORDS_MOST_TOKENS);
        const saying = new Map<string, readonly string[]>();

        for (const message of store.rowsOf(ENTITY_KIND.INBOX_MESSAGE)) {
          const words = wordsOf(message);
          const before = saying.get(message.threadId) ?? [];
          const said = tokens.filter((token) => before.includes(token) || words.includes(token));

          if (said.length > 0) saying.set(message.threadId, said);
        }

        return saying;
      }),
  };
}
