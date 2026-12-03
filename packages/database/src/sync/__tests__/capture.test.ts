import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { timestamptz } from "../../schemas/_helpers.js";
import { getTestDB, installSyncTables, syncDrift } from "../../testing/index.js";
import { TOPIC } from "../notification.js";
import { defineSyncTable } from "../sync-table.js";
import { SYNC_TABLES } from "../tables.js";

/**
 * The drift check on sync's capture: on a table only these tests create,
 * whose row names its workspace and task itself and takes its agents from
 * the parents of its group, a column added or a trigger no declaration
 * renders fails it; and the migrated database carries exactly the capture
 * the declarations render.
 */

const PROBE_PARENT = pgTable("sync_probe_parent", {
  id: uuid("id").primaryKey(),
  groupId: uuid("group_id").notNull(),
  agentId: text("agent_id"),
});

const probeColumns = {
  id: uuid("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  taskId: text("task_id"),
  groupId: uuid("group_id"),
  title: text("title").notNull(),
  touchedAt: timestamptz("touched_at"),
};

const PROBE = pgTable("sync_probe", probeColumns);

/** The same table once a column is added to it. */
const PROBE_WITH_NOTE = pgTable("sync_probe", { ...probeColumns, note: text("note") });

const PROBE_SQL = [
  "create table sync_probe_parent (id uuid primary key, group_id uuid not null, agent_id text)",
  "create table sync_probe (id uuid primary key, workspace_id text not null, task_id text, group_id uuid, title text not null, touched_at timestamptz)",
];

/** The probe declared synced. */
const probeSync = defineSyncTable(PROBE, {
  topics: [
    { kind: TOPIC.WORKSPACE, column: PROBE.workspaceId },
    { kind: TOPIC.TASK, column: PROBE.taskId },
    {
      through: PROBE_PARENT,
      key: PROBE_PARENT.groupId,
      by: PROBE.groupId,
      topics: [{ kind: TOPIC.AGENT, column: PROBE_PARENT.agentId }],
    },
  ],
  ignore: [PROBE.touchedAt],
});

const probeWithNoteSync = defineSyncTable(PROBE_WITH_NOTE, {
  topics: [
    { kind: TOPIC.WORKSPACE, column: PROBE_WITH_NOTE.workspaceId },
    { kind: TOPIC.TASK, column: PROBE_WITH_NOTE.taskId },
    {
      through: PROBE_PARENT,
      key: PROBE_PARENT.groupId,
      by: PROBE_WITH_NOTE.groupId,
      topics: [{ kind: TOPIC.AGENT, column: PROBE_PARENT.agentId }],
    },
  ],
  ignore: [PROBE_WITH_NOTE.touchedAt],
});

/** The test database with the probe's tables created and their capture installed, as a migration would. */
const probeDB = Layer.provideMerge(
  Layer.effectDiscard(
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;

      for (const statement of PROBE_SQL) yield* client.unsafe(statement);
      yield* installSyncTables([probeSync]);
    }),
  ),
  getTestDB(),
);

it.layer(probeDB)("the drift check on a synced table", (it) => {
  it.effect("a column added fails it until the table's triggers are regenerated", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      yield* client.unsafe("alter table sync_probe add column note text");

      const before = yield* syncDrift([...SYNC_TABLES, probeWithNoteSync]);
      yield* installSyncTables([probeWithNoteSync]);
      const after = yield* syncDrift([...SYNC_TABLES, probeWithNoteSync]);

      assert.deepEqual(
        before.map((object) => object.object),
        ["app_sync_update"],
      );
      assert.deepEqual(after, []);
    }),
  );

  it.effect("a sync trigger no declaration renders fails it", () =>
    Effect.gen(function* () {
      const drift = yield* syncDrift(SYNC_TABLES);

      assert.deepEqual(
        drift.map((object) => [object.table, object.object, object.rendered]).sort(),
        [
          ["sync_probe", "app_sync_update", undefined],
          ["sync_probe", "app_sync_write", undefined],
        ],
      );
    }),
  );
});

it.layer(getTestDB())("the drift check on the migrated database", (it) => {
  it.effect("passes: it carries exactly the capture the declarations render", () =>
    Effect.gen(function* () {
      assert.deepEqual(
        yield* syncDrift(SYNC_TABLES),
        [],
        "regenerate the drifted tables' capture: pnpm --filter @repo/database sync:render <migration> <table>…",
      );
    }),
  );
});
