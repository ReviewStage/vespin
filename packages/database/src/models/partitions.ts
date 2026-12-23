import { Duration, Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { type DatabaseServices, inTransaction, type StoreFailure } from "../core/query.js";
import { releaseSessionBlobsOf } from "./claude-session-entries.js";
import { runnerLinesWaitIn, tombstoneRunnerLineFilesOf } from "./runner-line-store.js";

type PartitionEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const PARTITION_PERIOD = { DAY: "day", MONTH: "month" } as const;

type PartitionPeriod = (typeof PARTITION_PERIOD)[keyof typeof PARTITION_PERIOD];

const PARTITIONS_AHEAD = { DAYS: 14, MONTHS: 2 } as const;

const PARTITION_LOCK_TIMEOUT = "2s";

interface AgedPartition {
  readonly name: string;
  readonly to: Date;
}

export interface PartitionedTable {
  readonly name: string;
  readonly period: PartitionPeriod;
  readonly retention: Duration.Duration | undefined;
  readonly held?: (partition: AgedPartition) => PartitionEffect<boolean>;
  readonly beforeDetach?: (partition: AgedPartition) => PartitionEffect<void>;
  readonly beforeDrop?: (partition: AgedPartition) => PartitionEffect<void>;
}

export interface PartitionUpkeep {
  readonly created: readonly string[];
  readonly dropped: readonly string[];
  readonly held: readonly string[];
}

const PARTITION_STATE = {
  ATTACHED: "attached",
  DETACHING: "detaching",
  DETACHED: "detached",
} as const;

const PartitionSchema = Schema.Struct({
  name: Schema.String,
  to: Schema.Date,
  state: Schema.Literals(Object.values(PARTITION_STATE)),
});

type Partition = typeof PartitionSchema.Type;

const isPartitioned = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ name: Schema.String }),
  execute: (table) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select relname as name from pg_class
        where relnamespace = 'public'::regnamespace and relkind = 'p' and relname = ${table}`,
    ),
});

const findPartitions = SqlSchema.findAll({
  Request: Schema.Struct({ table: Schema.String, period: Schema.String }),
  Result: PartitionSchema,
  execute: ({ table, period }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        select child.relname as name,
          (regexp_match(pg_get_expr(child.relpartbound, child.oid), 'TO \\(''([^'']+)''\\)'))[1]::timestamptz as "to",
          case when link.inhdetachpending then ${PARTITION_STATE.DETACHING} else ${PARTITION_STATE.ATTACHED} end as state
        from pg_inherits as link
        join pg_class as child on child.oid = link.inhrelid
        where link.inhparent = (
          select oid from pg_class where relnamespace = 'public'::regnamespace and relname = ${table}
        )
        union all
        select relname as name,
          (to_date(right(relname, 8), 'YYYYMMDD')::timestamp + ('1 ' || ${period})::interval) at time zone 'UTC' as "to",
          ${PARTITION_STATE.DETACHED} as state
        from pg_class
        where relnamespace = 'public'::regnamespace and relkind = 'r' and not relispartition
          and relname ~ ('^' || ${table} || '_[0-9]{8}$')
        order by "to"`,
    ),
});

function startOf(period: PartitionPeriod, at: Date): Date {
  return new Date(
    Date.UTC(
      at.getUTCFullYear(),
      at.getUTCMonth(),
      period === PARTITION_PERIOD.DAY ? at.getUTCDate() : 1,
    ),
  );
}

function after(period: PartitionPeriod, start: Date, periods: number): Date {
  const next = new Date(start);

  if (period === PARTITION_PERIOD.DAY) next.setUTCDate(next.getUTCDate() + periods);
  else next.setUTCMonth(next.getUTCMonth() + periods);

  return next;
}

function missingStarts(
  period: PartitionPeriod,
  partitions: readonly Partition[],
  now: Date,
): readonly Date[] {
  const current = startOf(period, now);
  const ahead = period === PARTITION_PERIOD.DAY ? PARTITIONS_AHEAD.DAYS : PARTITIONS_AHEAD.MONTHS;
  const last = after(period, current, ahead);
  const starts: Date[] = [];

  let start =
    partitions.findLast((partition) => partition.state !== PARTITION_STATE.DETACHED)?.to ?? current;

  while (start <= last) {
    starts.push(start);
    start = after(period, start, 1);
  }

  return starts;
}

const lockedBriefly = <A>(change: PartitionEffect<A>): PartitionEffect<A> =>
  inTransaction(
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      yield* client`select set_config('lock_timeout', ${PARTITION_LOCK_TIMEOUT}, true)`;

      return yield* change;
    }),
  );

const partitionCreated = (table: PartitionedTable, from: Date): PartitionEffect<string> =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    const name = `${table.name}_${from.toISOString().slice(0, 10).replaceAll("-", "")}`;
    const to = after(table.period, from, 1);

    yield* lockedBriefly(
      Effect.gen(function* () {
        yield* client.unsafe(
          `create table "${name}" (like "${table.name}" including defaults including constraints including generated)`,
        );
        yield* client.unsafe(
          `alter table "${table.name}" attach partition "${name}" for values from ('${from.toISOString()}') to ('${to.toISOString()}')`,
        );
      }),
    );
    yield* Effect.logInfo(`a partition was created: ${name}`);

    return name;
  });

const partitionDropped = (table: PartitionedTable, partition: Partition): PartitionEffect<void> =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    if (partition.state === PARTITION_STATE.ATTACHED && table.beforeDetach !== undefined) {
      yield* lockedBriefly(table.beforeDetach(partition));
    }

    if (partition.state !== PARTITION_STATE.DETACHED) {
      yield* client.unsafe(
        `alter table "${table.name}" detach partition "${partition.name}" ${partition.state === PARTITION_STATE.DETACHING ? "finalize" : "concurrently"}`,
      );
    }

    yield* lockedBriefly(
      Effect.gen(function* () {
        if (table.beforeDrop !== undefined) yield* table.beforeDrop(partition);
        yield* client.unsafe(`drop table "${partition.name}"`);
      }),
    );
    yield* Effect.logInfo(`a partition was dropped: ${partition.name}`);
  });

const SYNC_LOG_RETENTION = Duration.days(4);

const syncLogHeld = ({ name, to }: AgedPartition): PartitionEffect<boolean> =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const surviving = yield* client`
      select 1 from sync_log
      where created_at >= ${to}
        and txid > (select coalesce(max(txid), 0) from ${client(name)})
      limit 1`;

    return surviving.length === 0;
  });

const syncLogFloorRaised = ({ name, to }: AgedPartition): PartitionEffect<void> =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    yield* client`
      delete from sync_log
      where created_at >= ${to} and txid <= (select max(txid) from ${client(name)})`;
    yield* client`truncate ${client(name)}`;
  });

export const PARTITIONED_TABLES: readonly PartitionedTable[] = [
  {
    name: "claude_session_entry",
    period: PARTITION_PERIOD.DAY,
    retention: Duration.days(35),
    beforeDrop: ({ name }) => releaseSessionBlobsOf(name),
  },
  {
    name: "runner_line",
    period: PARTITION_PERIOD.MONTH,
    retention: Duration.days(90),
    held: ({ name, to }) =>
      Effect.tap(runnerLinesWaitIn(name, to), (waiting) =>
        waiting
          ? Effect.logError(`a partition past its retention holds waiting runner lines: ${name}`)
          : Effect.void,
      ),
    beforeDrop: ({ name }) => tombstoneRunnerLineFilesOf(name),
  },
  {
    name: "sync_log",
    period: PARTITION_PERIOD.DAY,
    retention: SYNC_LOG_RETENTION,
    held: syncLogHeld,
    beforeDetach: syncLogFloorRaised,
  },
  { name: "usage_charge", period: PARTITION_PERIOD.MONTH, retention: undefined },
  { name: "hosted_usage", period: PARTITION_PERIOD.MONTH, retention: Duration.days(396) },
];

const tableKept = (table: PartitionedTable, now: number): PartitionEffect<PartitionUpkeep> =>
  Effect.gen(function* () {
    if ((yield* isPartitioned(table.name)).length === 0) {
      return { created: [], dropped: [], held: [] };
    }

    const partitions = yield* findPartitions({ table: table.name, period: table.period });

    const created = yield* Effect.forEach(
      missingStarts(table.period, partitions, new Date(now)),
      (start) => partitionCreated(table, start),
    );

    const dropped: string[] = [];
    const held: string[] = [];

    if (table.retention !== undefined) {
      const cutoff = now - Duration.toMillis(table.retention);

      for (const partition of partitions.filter(({ to }) => to.getTime() <= cutoff)) {
        if (
          partition.state === PARTITION_STATE.ATTACHED &&
          table.held !== undefined &&
          (yield* table.held(partition))
        ) {
          held.push(partition.name);
          continue;
        }

        yield* partitionDropped(table, partition);
        dropped.push(partition.name);
      }
    }

    return { created, dropped, held };
  });

export function keepPartitions(
  now: number,
  tables: readonly PartitionedTable[] = PARTITIONED_TABLES,
): PartitionEffect<PartitionUpkeep> {
  return Effect.gen(function* () {
    const kept = yield* Effect.forEach(tables, (table) => tableKept(table, now));

    return {
      created: kept.flatMap(({ created }) => created),
      dropped: kept.flatMap(({ dropped }) => dropped),
      held: kept.flatMap(({ held }) => held),
    };
  });
}
