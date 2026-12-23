import { getColumnTable } from "drizzle-orm";
import { getTableConfig, type PgColumn, type PgTable } from "drizzle-orm/pg-core";
import type { TopicKind } from "./notification.js";

export const SYNC_OBJECT_PREFIX = "app_sync_";

const IDENTIFIER_BYTES = 63;

export const LOG = {
  EVERY: "every",
  ROWS: "rows",
} as const;

type SyncLogWrites = (typeof LOG)[keyof typeof LOG];

export const TOPIC_ON = {
  WRITE: "write",
  DELETE: "delete",
  CHANGE: "change",
} as const;

type TopicOn = (typeof TOPIC_ON)[keyof typeof TOPIC_ON];

type ColumnOf<T extends PgTable> = T["_"]["columns"][keyof T["_"]["columns"]];

interface SyncOwnTopic<T extends PgTable> {
  readonly kind: TopicKind;
  readonly column: ColumnOf<T>;
  readonly on?: TopicOn;
  readonly changes?: readonly ColumnOf<T>[];
  readonly naming?: readonly ColumnOf<T>[];
}

interface SyncLogSubject<T extends PgTable> {
  readonly column: ColumnOf<T>;
  readonly name: string;
}

interface SyncLookupTopic<T extends PgTable> {
  readonly kind: TopicKind;
  readonly column: PgColumn;
  readonly on?: typeof TOPIC_ON.WRITE | typeof TOPIC_ON.CHANGE;
  readonly changes?: readonly ColumnOf<T>[];
}

interface SyncLookup<T extends PgTable> {
  readonly through: PgTable;
  readonly key: PgColumn;
  readonly by: ColumnOf<T>;
  readonly topics: readonly SyncLookupTopic<T>[];
}

type SyncTopicSource<T extends PgTable> = SyncOwnTopic<T> | SyncLookup<T>;

export interface SyncTableOptions<T extends PgTable> {
  readonly topics: readonly SyncTopicSource<T>[];
  readonly ignore?: readonly ColumnOf<T>[];
  readonly log?: SyncLogWrites;
  readonly logUpdatesOf?: readonly ColumnOf<T>[];
  readonly logKey?: readonly ColumnOf<T>[];
  readonly logBySubject?: readonly SyncLogSubject<T>[];
}

export interface SyncColumnTopic {
  readonly kind: TopicKind;
  readonly column: string;
  readonly on: TopicOn;
  readonly changes: readonly string[];
  readonly naming?: readonly string[];
}

export interface SyncTableLookup {
  readonly table: string;
  readonly key: string;
  readonly by: string;
  readonly topics: readonly SyncColumnTopic[];
}

export interface SyncTableLog {
  readonly writes: SyncLogWrites;
  readonly key: readonly string[];
  readonly updatesOf: readonly string[];
  readonly subjects?: readonly { readonly column: string; readonly name: string }[];
}

export interface SyncTable {
  readonly name: string;
  readonly watched: readonly string[];
  readonly ignored: readonly string[];
  readonly topics: readonly SyncColumnTopic[];
  readonly lookups: readonly SyncTableLookup[];
  readonly log: SyncTableLog | undefined;
}

function assertColumnOf(table: PgTable, column: PgColumn, role: string): void {
  if (getColumnTable(column) !== table) {
    throw new Error(
      `${role} ${column.name} is not a column of ${getTableConfig(table).name}, which declares it`,
    );
  }
}

function lookupOf<T extends PgTable>(table: T, lookup: SyncLookup<T>): SyncTableLookup {
  assertColumnOf(table, lookup.by, "the lookup's key");
  assertColumnOf(lookup.through, lookup.key, "the lookup's parent key");

  for (const topic of lookup.topics) {
    assertColumnOf(lookup.through, topic.column, "a looked-up topic");

    if (topic.changes !== undefined && (topic.on ?? TOPIC_ON.WRITE) === TOPIC_ON.WRITE) {
      throw new Error("a lookup names changes on a topic it notifies on every write");
    }

    for (const column of topic.changes ?? []) assertColumnOf(table, column, "a topic's change");
  }

  if (lookup.topics.length === 0) throw new Error("a lookup names no topics");

  return {
    table: getTableConfig(lookup.through).name,
    key: lookup.key.name,
    by: lookup.by.name,
    topics: lookup.topics.map((topic) => ({
      kind: topic.kind,
      column: topic.column.name,
      on: topic.on ?? TOPIC_ON.WRITE,
      changes: (topic.changes ?? []).map((column) => column.name),
    })),
  };
}

function primaryKeyOf(table: PgTable): readonly string[] {
  const config = getTableConfig(table);

  const key =
    config.primaryKeys[0]?.columns.map((column) => column.name) ??
    config.columns.flatMap((column) => (column.primary ? [column.name] : []));

  if (key.length === 0) throw new Error(`${config.name} is logged but has no primary key`);

  return key;
}

export function defineSyncTable<T extends PgTable>(
  table: T,
  { topics, ignore = [], log, logUpdatesOf = [], logKey, logBySubject = [] }: SyncTableOptions<T>,
): SyncTable {
  const config = getTableConfig(table);

  if (config.schema !== undefined) throw new Error(`${config.name} is synced outside public`);

  if (Buffer.byteLength(`${SYNC_OBJECT_PREFIX}${config.name}`) > IDENTIFIER_BYTES) {
    throw new Error(`${config.name} is too long a name for its sync function`);
  }

  if (topics.length === 0) throw new Error(`${config.name} is synced on no topics`);

  for (const column of ignore) assertColumnOf(table, column, "an ignored column");
  const own = topics.flatMap((source) => ("column" in source ? [source] : []));

  const lookups = topics.flatMap((source) =>
    "through" in source ? [lookupOf(table, source)] : [],
  );

  for (const topic of own) {
    assertColumnOf(table, topic.column, "a topic's column");

    if (topic.changes !== undefined && (topic.on ?? TOPIC_ON.WRITE) === TOPIC_ON.WRITE) {
      throw new Error(`${config.name} names changes on a topic it notifies on every write`);
    }

    for (const column of topic.changes ?? []) assertColumnOf(table, column, "a topic's change");

    for (const column of topic.naming ?? []) assertColumnOf(table, column, "a topic's subject");
  }

  const ignored = new Set(ignore.map((column) => column.name));

  const read = [
    ...own.flatMap((topic) => [
      topic.column.name,
      ...(topic.changes ?? []).map(({ name }) => name),
    ]),
    ...lookups.flatMap((lookup) => [lookup.by, ...lookup.topics.flatMap((topic) => topic.changes)]),
  ];

  for (const column of read) {
    if (ignored.has(column)) {
      throw new Error(`${config.name} ignores ${column}, which it reads topics from`);
    }
  }

  if (logUpdatesOf.length > 0 && log !== LOG.ROWS) {
    throw new Error(`${config.name} names updates to log but does not log its rows alone`);
  }

  if (logKey !== undefined && log === undefined) {
    throw new Error(`${config.name} names a log key but is not logged`);
  }

  if (logKey?.length === 0) throw new Error(`${config.name} logs its rows by no column`);

  for (const column of logKey ?? []) {
    assertColumnOf(table, column, "a log key's column");

    if (ignored.has(column.name)) {
      throw new Error(`${config.name} ignores ${column.name}, which it logs rows by`);
    }
  }

  if (logBySubject.length > 0 && log === undefined) {
    throw new Error(`${config.name} names its log's subjects but is not logged`);
  }

  for (const { column } of logBySubject) assertColumnOf(table, column, "a log's subject");

  for (const column of logUpdatesOf) {
    assertColumnOf(table, column, "a logged update's column");

    if (ignored.has(column.name)) {
      throw new Error(`${config.name} ignores ${column.name}, whose updates it logs`);
    }
  }

  return {
    name: config.name,
    watched: config.columns.flatMap((column) => (ignored.has(column.name) ? [] : [column.name])),
    ignored: [...ignored],
    topics: own.map((topic) => ({
      kind: topic.kind,
      column: topic.column.name,
      on: topic.on ?? TOPIC_ON.WRITE,
      changes: (topic.changes ?? []).map((column) => column.name),
      ...(topic.naming === undefined
        ? undefined
        : { naming: topic.naming.map((column) => column.name) }),
    })),
    lookups,
    log:
      log === undefined
        ? undefined
        : {
            writes: log,
            key: logKey === undefined ? primaryKeyOf(table) : logKey.map(({ name }) => name),
            updatesOf: logUpdatesOf.map((column) => column.name),
            ...(logBySubject.length === 0
              ? undefined
              : {
                  subjects: logBySubject.map(({ column, name }) => ({ column: column.name, name })),
                }),
          },
  };
}

export function syncSubject(table: SyncTable, column: PgColumn): SyncTable {
  const subject = table.log?.subjects?.find((each) => each.column === column.name);

  if (subject === undefined) {
    throw new Error(`${table.name} logs no rows by their ${column.name}`);
  }

  return { ...table, name: subject.name };
}
