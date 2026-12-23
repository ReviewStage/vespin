import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { sql as drizzleSql } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { Database } from "../../core/query.js";
import { claudeSessionBlob, claudeSessionEntry } from "../../schemas/claude-session-entry.js";
import { messages, turns } from "../../schemas/storage.js";
import { getTestDB, openAccount, openManagerAgent } from "../../testing/index.js";
import {
  keepPartitions,
  PARTITION_PERIOD,
  PARTITIONED_TABLES,
  type PartitionedTable,
} from "../partitions.js";
import { acceptRunnerLine, queueRunnerLine } from "../runner-line-store.js";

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

it.layer(getTestDB())("partitions of session entries and runner lines", (it) => {
  it.effect("a drop frees what its rows named, and waits for a line whose turn is open", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const db = yield* Database;
      const userId = yield* openAccount;
      const { id: agentId, conversationId } = yield* openManagerAgent(userId);
      const later = drizzleSql<Date>`now() + interval '10 days'`;
      const entry = { conversationId, projectKey: "project", sessionId: "session", entry: {} };

      yield* db.insert(claudeSessionEntry).values([
        { ...entry, blobKeys: ["aged", "shared"] },
        { ...entry, blobKeys: ["shared"] },
        { ...entry, blobKeys: ["shared"], createdAt: later },
      ]);

      const lineId = randomUUID();
      const turnId = randomUUID();
      yield* db.insert(turns).values({
        id: turnId,
        userId,
        conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.QUEUED,
      });
      yield* db.insert(messages).values({
        userId,
        conversationId,
        seq: 1,
        clientId: lineId,
        role: "user",
        parts: [],
        placedAt: new Date(0),
        turnId,
      });
      yield* queueRunnerLine(userId, { agentId, launch: 1, text: "config" });
      yield* queueRunnerLine(userId, {
        agentId,
        launch: 1,
        text: "waiting",
        lineId,
        files: [{ path: "a.txt", mode: 0o644, blobKey: "file", byteCount: 1 }],
      });

      const [entries] = yield* partitionsOf("claude_session_entry");
      const [lines] = yield* partitionsOf("runner_line");

      const upkeepIn = (days: number, table: string) =>
        Effect.flatMap(
          sql<{ readonly at: string }>`
            select (extract(epoch from now() + ${days} * interval '1 day') * 1000)::bigint::text as at`,
          (rows) =>
            keepPartitions(
              Number(rows[0]?.at),
              PARTITIONED_TABLES.filter(({ name }) => name === table),
            ),
        );

      expect((yield* upkeepIn(41, "claude_session_entry")).dropped).toContain(entries);
      expect(
        yield* db
          .select({ key: claudeSessionBlob.key, refs: claudeSessionBlob.refs })
          .from(claudeSessionBlob)
          .orderBy(claudeSessionBlob.key),
      ).toEqual([
        { key: "aged", refs: 0 },
        { key: "shared", refs: 1 },
      ]);

      expect((yield* upkeepIn(130, "runner_line")).held).toEqual([lines]);
      expect(Option.isNone(yield* acceptRunnerLine(userId, agentId, lineId))).toBe(true);
      expect((yield* upkeepIn(130, "runner_line")).dropped).toContain(lines);
      expect(yield* sql`select key from attachment_blob_tombstone where key = 'file'`).toEqual([
        { key: "file" },
      ]);
    }),
  );
});
