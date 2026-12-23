import { expect, it } from "@effect/vitest";
import { Duration, Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { getTestDB, openAccount } from "../../testing/index.js";
import { keepPartitions, PARTITION_PERIOD, type PartitionedTable } from "../partitions.js";

const NOW = Date.UTC(2027, 0, 20, 12);

const partitionsOf = (table: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql<{ readonly name: string }>`
      select inhrelid::regclass::text as name from pg_inherits
      where inhparent = ${table}::regclass order by name`;

    return rows.map(({ name }) => name);
  });

it.layer(getTestDB())("partition upkeep", (it) => {
  it.effect("a key's receipt is claimed once, whichever day's partition a retry lands in", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;

      const claimedAt = (writtenAt: string) =>
        Effect.map(
          sql`
            insert into write_receipt (user_id, key, written_at)
            values (${owner}, 'once', now() + ${writtenAt}::interval)
            on conflict do nothing returning key`,
          (rows) => rows.length,
        );

      yield* keepPartitions(Date.now());
      expect(yield* claimedAt("0 days")).toBe(1);
      expect(yield* claimedAt("0 days")).toBe(0);
      expect(yield* claimedAt("7 days")).toBe(0);
    }),
  );

  it.effect(
    "drops a day of sync_log once a later txid stands, and leaves no later row at or under its highest txid even where the drop stops halfway",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql.unsafe("drop table sync_log");
        yield* sql.unsafe(
          `create table sync_log (txid bigint not null, created_at timestamptz not null default now(), table_name text not null, key jsonb not null, topics jsonb not null) partition by range (created_at)`,
        );
        yield* sql.unsafe("create index sync_log_txid on sync_log (txid)");
        yield* sql.unsafe(
          `create table sync_log_20270110 partition of sync_log for values from (minvalue) to ('2027-01-15T00:00:00Z')`,
        );
        yield* keepPartitions(NOW);

        const partitions = yield* partitionsOf("sync_log");
        expect(partitions[1]).toBe("sync_log_20270115");
        expect(partitions.at(-1)).toBe("sync_log_20270203");

        yield* sql.unsafe(
          `insert into sync_log (txid, created_at, table_name, key, topics) values
            (100, '2027-01-14T23:59:59Z', 'task', '[]', '[]'),
            (90, '2027-01-15T00:00:01Z', 'task', '[]', '[]')`,
        );
        expect((yield* keepPartitions(NOW)).held).toEqual([
          "sync_log_20270110",
          "sync_log_20270115",
        ]);

        yield* sql.unsafe(
          `insert into sync_log (txid, created_at, table_name, key, topics) values
            (101, '2027-01-15T00:00:02Z', 'task', '[]', '[]')`,
        );
        yield* sql.unsafe("create view reading as select txid from sync_log_20270110");
        yield* Effect.flip(keepPartitions(NOW));
        expect(yield* sql`select txid::text as txid from sync_log`).toEqual([{ txid: "101" }]);

        yield* sql.unsafe("drop view reading");
        expect(yield* keepPartitions(NOW)).toEqual({
          created: [],
          dropped: ["sync_log_20270110"],
          held: ["sync_log_20270115"],
        });
      }),
  );

  it.effect(
    "finishes a drop an earlier run left detached, and rolls back what a failed drop did",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql.unsafe("create table aged (at date not null) partition by range (at)");
        yield* sql.unsafe("create table aged_20261101 (at date not null)");
        yield* sql.unsafe(
          "create table aged_20261201 partition of aged for values from ('2026-12-01') to ('2027-01-01')",
        );
        yield* sql.unsafe("create table aged_drops (name text)");

        const aged: PartitionedTable = {
          name: "aged",
          period: PARTITION_PERIOD.MONTH,
          retention: Duration.days(10),
          beforeDrop: ({ name }) => Effect.asVoid(sql`insert into aged_drops values (${name})`),
        };

        const failing: PartitionedTable = {
          ...aged,
          beforeDrop: (partition) =>
            Effect.andThen(aged.beforeDrop?.(partition) ?? Effect.void, sql.unsafe("select 1/0")),
        };

        yield* Effect.flip(keepPartitions(NOW, [failing]));
        expect(yield* sql`select name from aged_drops`).toEqual([]);

        expect((yield* keepPartitions(NOW, [aged])).dropped).toEqual([
          "aged_20261101",
          "aged_20261201",
        ]);
        expect(yield* partitionsOf("aged")).toEqual([
          "aged_20270101",
          "aged_20270201",
          "aged_20270301",
        ]);
      }),
  );
});
