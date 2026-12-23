import { lt, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { syncLog } from "../schemas/sync-log.js";
import { loggedNamesOf, tableNameOf } from "../sync/logged-names.js";

type SyncLogEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const SYNC_LOG = {
  KEEP_MS: 3 * 24 * 60 * 60 * 1_000,
  PRUNE_TRANSACTIONS: 5_000,
  MOST: 50_000,
} as const;

export interface SyncStanding {
  readonly settled: number;
  readonly behind: number;
  readonly floor: number | undefined;
}

const LoggedTopicSchema = Schema.Tuple([Schema.String, Schema.String]);

const SyncWindowRowSchema = Schema.Struct({
  table: Schema.String,
  key: Schema.Array(
    Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Null])),
  ),
  topics: Schema.Array(LoggedTopicSchema),
  reached: Schema.Boolean,
});

export type SyncWindowRow = typeof SyncWindowRowSchema.Type;

const SyncLogRowSchema = Schema.Struct({
  table: Schema.String,
  key: SyncWindowRowSchema.fields.key,
  topics: SyncWindowRowSchema.fields.topics,
  txids: Schema.Array(Schema.String),
});

export type SyncLogRow = typeof SyncLogRowSchema.Type;

type LoggedTopic = SyncWindowRow["topics"][number];

export interface SyncWindow {
  readonly floor: number | undefined;
  readonly rows: readonly SyncWindowRow[];
  readonly txids: readonly string[];
}

export interface SyncReachAsk {
  readonly tables: readonly string[];
  readonly anyTopic: readonly string[];
  readonly topics: readonly (readonly [string, string])[];
}

export interface SyncWindowAsk extends SyncReachAsk {
  readonly past: number;
  readonly settled: number;
}

export interface SyncTailAsk {
  readonly past: number | undefined;
  readonly most: number;
}

export interface SyncTail extends SyncStanding {
  readonly rows: readonly SyncLogRow[];
  readonly overflowed: boolean;
}

const SETTLED_TXID = sql`pg_snapshot_xmin(pg_current_snapshot())::text::bigint`;

const findStanding = SqlSchema.findOne({
  Request: Schema.Void,
  Result: Schema.Struct({
    settled: Schema.NumberFromString,
    behind: Schema.NumberFromString,
    floor: Schema.NullOr(Schema.NumberFromString),
  }),
  execute: () =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select pg_snapshot_xmin(standing)::text as settled,
          (pg_snapshot_xmax(standing)::text::bigint - pg_snapshot_xmin(standing)::text::bigint)::text as behind,
          (select txid from ops.sync_log order by txid limit 1)::text as floor
        from pg_current_snapshot() as standing`,
    ),
});

const findWindow = SqlSchema.findOne({
  Request: Schema.Struct({
    past: Schema.Number,
    settled: Schema.Number,
    tables: Schema.String,
    anyTopic: Schema.String,
    topics: Schema.String,
    most: Schema.Number,
  }),
  Result: Schema.Struct({
    floor: Schema.NullOr(Schema.NumberFromString),
    rows: Schema.Array(SyncLogRowSchema),
  }),
  execute: ({ past, settled, tables, anyTopic, topics, most }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select
          (select txid from ops.sync_log order by txid limit 1)::text as floor,
          coalesce((
            select jsonb_agg(taken) from (
              select table_name as "table", key, topics, jsonb_agg(distinct txid::text) as txids
              from ops.sync_log
              where txid >= ${past} and txid < ${settled}
                and table_name in (select jsonb_array_elements_text(${tables}::jsonb))
                and (
                  table_name in (select jsonb_array_elements_text(${anyTopic}::jsonb))
                  or exists (
                    select 1 from jsonb_array_elements(${topics}::jsonb) as reader(topic)
                    where sync_log.topics @> jsonb_build_array(reader.topic)
                  )
                )
              group by table_name, key, topics
              limit ${most + 1}
            ) as taken
          ), '[]'::jsonb) as rows`,
    ),
});

const findTail = SqlSchema.findOne({
  Request: Schema.Struct({ past: Schema.NullOr(Schema.Number), most: Schema.Number }),
  Result: Schema.Struct({
    settled: Schema.NumberFromString,
    behind: Schema.NumberFromString,
    floor: Schema.NullOr(Schema.NumberFromString),
    rows: Schema.Array(SyncLogRowSchema),
  }),
  execute: ({ past, most }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with standing as (
          select pg_snapshot_xmin(pg_current_snapshot())::text::bigint as settled,
            pg_snapshot_xmax(pg_current_snapshot())::text::bigint as ahead
        )
        select standing.settled::text as settled,
          (standing.ahead - standing.settled)::text as behind,
          (select txid from ops.sync_log order by txid limit 1)::text as floor,
          coalesce((
            select jsonb_agg(logged order by logged.txid) from (
              select sync_log.txid, table_name as "table", key, topics,
                jsonb_build_array(sync_log.txid::text) as txids
              from ops.sync_log
              where ${past}::bigint is not null
                and sync_log.txid >= ${past}::bigint and sync_log.txid < standing.settled
              order by sync_log.txid
              limit ${most + 1}
            ) as logged
          ), '[]'::jsonb) as rows
        from standing`,
    ),
});

const deletePrunable = SqlSchema.findAll({
  Request: Schema.Struct({ youngAfter: Schema.Date, transactions: Schema.Int }),
  Result: Schema.Struct({ txid: Schema.Number }),
  execute: ({ youngAfter, transactions }) =>
    Database.use((db) => {
      const firstYoung = sql`(select ${syncLog.txid} from ${syncLog} where ${syncLog.at} > ${youngAfter.toISOString()}::timestamptz order by ${syncLog.txid} limit 1)`;
      const newest = sql`(select ${syncLog.txid} from ${syncLog} order by ${syncLog.txid} desc limit 1)`;
      const sweepEnd = sql`(select distinct ${syncLog.txid} from ${syncLog} order by ${syncLog.txid} offset ${transactions} limit 1)`;

      return db
        .delete(syncLog)
        .where(lt(syncLog.txid, sql`least(${firstYoung}, ${SETTLED_TXID}, ${newest}, ${sweepEnd})`))
        .returning({ txid: syncLog.txid });
    }),
});

function underTableName(row: SyncLogRow): SyncLogRow {
  return { ...row, table: tableNameOf(row.table) };
}

export function syncStanding(): SyncLogEffect<SyncStanding> {
  return findStanding(undefined).pipe(
    Effect.map(({ settled, behind, floor }) => ({ settled, behind, floor: floor ?? undefined })),
    Effect.catchTag("NoSuchElementError", (error) => Effect.die(error)),
  );
}

function reachOf(topics: readonly (readonly [string, string])[]) {
  const byKind = new Map<string, Set<string>>();

  for (const [kind, id] of topics) byKind.set(kind, (byKind.get(kind) ?? new Set()).add(id));

  return (logged: readonly LoggedTopic[]) =>
    logged.some(([kind, id]) => byKind.get(kind)?.has(id) === true);
}

function firstOfEach(rows: readonly SyncWindowRow[]): readonly SyncWindowRow[] {
  const byTable = new Map<string, Map<string, Map<string, SyncWindowRow>>>();

  for (const row of rows) {
    const ofTable = byTable.get(row.table) ?? new Map<string, Map<string, SyncWindowRow>>();
    const key = JSON.stringify(row.key);
    const ofKey = ofTable.get(key) ?? new Map<string, SyncWindowRow>();
    const topics = JSON.stringify(row.topics);

    if (!ofKey.has(topics)) ofKey.set(topics, row);
    byTable.set(row.table, ofTable.set(key, ofKey));
  }

  return [...byTable.values()].flatMap((ofTable) =>
    [...ofTable.values()].flatMap((ofKey) => [...ofKey.values()]),
  );
}

export function syncWindowOf(
  rows: readonly SyncLogRow[],
  ask: SyncReachAsk,
): Pick<SyncWindow, "rows" | "txids"> {
  const tables = new Set(ask.tables);
  const anyTopic = new Set(ask.anyTopic);
  const reached = reachOf(ask.topics);
  const txids = new Set<string>();

  const window = rows.flatMap((row): readonly SyncWindowRow[] => {
    if (!tables.has(row.table)) return [];
    const reaches = reached(row.topics);

    if (reaches) for (const txid of row.txids) txids.add(txid);

    return reaches || anyTopic.has(row.table)
      ? [{ table: row.table, key: row.key, topics: row.topics, reached: reaches }]
      : [];
  });

  return { rows: firstOfEach(window), txids: [...txids] };
}

export function readSyncWindow(ask: SyncWindowAsk): SyncLogEffect<SyncWindow> {
  return findWindow({
    past: ask.past,
    settled: ask.settled,
    tables: JSON.stringify(loggedNamesOf(ask.tables)),
    anyTopic: JSON.stringify(loggedNamesOf(ask.anyTopic)),
    topics: JSON.stringify(ask.topics),
    most: SYNC_LOG.MOST,
  }).pipe(
    Effect.map(({ floor, rows }) => ({
      floor: floor ?? undefined,
      ...syncWindowOf(rows.map(underTableName), ask),
    })),
    Effect.catchTag("NoSuchElementError", (error) => Effect.die(error)),
  );
}

export function readSyncTail(ask: SyncTailAsk): SyncLogEffect<SyncTail> {
  return findTail({ past: ask.past ?? null, most: ask.most }).pipe(
    Effect.map(({ settled, behind, floor, rows }) => ({
      settled,
      behind,
      floor: floor ?? undefined,
      rows: rows.slice(0, ask.most).map(underTableName),
      overflowed: rows.length > ask.most,
    })),
    Effect.catchTag("NoSuchElementError", (error) => Effect.die(error)),
  );
}

export function pruneSyncLog(now: Date): SyncLogEffect<number> {
  return Effect.map(
    deletePrunable({
      youngAfter: new Date(now.getTime() - SYNC_LOG.KEEP_MS),
      transactions: SYNC_LOG.PRUNE_TRANSACTIONS,
    }),
    (rows) => rows.length,
  );
}
