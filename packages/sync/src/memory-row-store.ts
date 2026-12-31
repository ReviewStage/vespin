import { Effect } from "effect";
import {
  type EntityKind,
  type EntityRows,
  type KindWriteBatch,
  type QueryEngine,
  type RowStore,
  type SyncCursor,
  type SyncCursorName,
  scopeHolds,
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
  };

  const cursors = new Map<string, string>();

  const moveCursor = (cursor: SyncCursor | undefined) => {
    if (cursor !== undefined) cursors.set(cursorKey(cursor), cursor.value);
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
          scopeHolds(scope, row) && !answered.has(row.id) ? [row.id] : [],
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
): MemoryQueryEngine<Rows> {
  return {
    viewport: <Kind extends EntityKind>(query: ViewportQuery<Kind>) =>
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
  };
}
