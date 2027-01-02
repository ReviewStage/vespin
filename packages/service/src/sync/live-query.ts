import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { SyncWindowRow } from "@repo/database/models/sync-log";
import type { SyncTopic, TopicKind } from "@repo/database/sync/notification";
import type { SyncTable } from "@repo/database/sync/sync-table";
import type { hostedContract } from "@repo/features/contract";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Effect } from "effect";

export type LiveReadName = keyof (typeof hostedContract)["live"];

export interface MovedWhere {
  readonly column: PgColumn;
  readonly is: string;
}

export interface SyncMoved {
  keys(table: SyncTable, column: PgColumn, where?: MovedWhere): readonly string[];
  topics(table: SyncTable, kind: TopicKind): readonly string[];
  named(
    table: SyncTable,
    column: PgColumn,
    kind: TopicKind,
  ): readonly { readonly key: string; readonly topics: readonly string[] }[];
}

export type LiveTopics =
  | readonly SyncTopic[]
  | Effect.Effect<readonly SyncTopic[], StoreFailure, DatabaseServices>;

function keyValues(
  row: SyncWindowRow,
  column: string,
  where?: { readonly column: string; readonly is: string },
): readonly string[] {
  return row.key.flatMap((key) => {
    if (where !== undefined && key[where.column] !== where.is) return [];
    const value = key[column];

    return value === undefined || value === null ? [] : [String(value)];
  });
}

export type OwnMovedSource =
  | {
      readonly table: SyncTable;
      readonly column: string;
      readonly where?: { readonly column: string; readonly is: string };
    }
  | { readonly table: SyncTable; readonly topic: TopicKind };

export function ownMovedKeys<Part extends string>(
  own: ReadonlyMap<
    Part,
    {
      readonly sources: readonly OwnMovedSource[];
    }
  >,
  rows: readonly SyncWindowRow[],
): ReadonlyMap<Part, ReadonlySet<string>> {
  const moved = new Map<Part, ReadonlySet<string>>();

  for (const [part, { sources }] of own) {
    const keys = sources.flatMap((source) =>
      rows
        .filter((row) => row.reached && row.table === source.table.name)
        .flatMap((row) =>
          "topic" in source
            ? row.topics.flatMap(([kind, id]) => (kind === source.topic ? [id] : []))
            : keyValues(row, source.column, source.where),
        ),
    );

    moved.set(part, new Set(keys));
  }

  return moved;
}

export function syncMovedOf(rows: readonly SyncWindowRow[]): SyncMoved {
  const of = (table: SyncTable) => rows.filter((row) => row.table === table.name);

  return {
    keys: (table, column, where) => {
      const named = where && { column: where.column.name, is: where.is };

      return [...new Set(of(table).flatMap((row) => keyValues(row, column.name, named)))];
    },
    topics: (table, kind) => [
      ...new Set(
        of(table).flatMap((row) =>
          row.topics.flatMap(([named, id]) => (named === kind ? [id] : [])),
        ),
      ),
    ],
    named: (table, column, kind) =>
      of(table).flatMap((row) => {
        const topics = row.topics.flatMap(([named, id]) => (named === kind ? [id] : []));

        return keyValues(row, column.name).map((key) => ({ key, topics }));
      }),
  };
}
