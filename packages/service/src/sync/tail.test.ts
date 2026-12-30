import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { TOPIC } from "@repo/database/sync/notification";
import { taskSync, turnsSync } from "@repo/database/sync/tables";
import { getTestDB } from "@repo/database/testing";
import { Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { lookGate, SyncTail, syncTail } from "./tail.js";

const READS = {
  account: { tables: [taskSync], topics: [[TOPIC.ACCOUNT, "a-1"]] },
  workspace: { tables: [taskSync], topics: [[TOPIC.WORKSPACE, "w-1"]] },
  conversation: { tables: [turnsSync], topics: [[TOPIC.CONVERSATION, "c-1"]] },
  reach: { tables: [taskSync], topics: [[TOPIC.REACH, "a-1"]] },
} as const;

type ReadName = keyof typeof READS;

const WRITES: readonly {
  readonly table: string;
  readonly topic: readonly [string, string];
  readonly wakes: ReadName;
}[] = [
  { table: "task", topic: [TOPIC.ACCOUNT, "a-1"], wakes: "account" },
  { table: "task", topic: [TOPIC.WORKSPACE, "w-1"], wakes: "workspace" },
  { table: "turns", topic: [TOPIC.CONVERSATION, "c-1"], wakes: "conversation" },
  { table: "task", topic: [TOPIC.REACH, "a-1"], wakes: "reach" },
];

it.layer(getTestDB())("a held read's look on the instance's tail", (it) => {
  it.effect(
    "a write on each kind of topic moves exactly the reads that topic reaches, and every other read skips its look",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const tail = Context.get(yield* Layer.build(syncTail), SyncTail);

        const gates = yield* Effect.forEach(Object.entries(READS), ([name, read]) =>
          Effect.map(
            Effect.provideService(lookGate({ name, ...read }), SyncTail, tail),
            (gate) => [name, Option.getOrThrow(gate)] as const,
          ),
        );

        for (const [, gate] of gates) yield* gate.unmoved([]);

        for (const write of WRITES) {
          const inserted = yield* sql<{ readonly txid: string }>`
            insert into sync_log (txid, table_name, key, topics)
            values (pg_current_xact_id()::text::bigint, ${write.table}, ${JSON.stringify([{ id: write.wakes }])}::jsonb, ${JSON.stringify([write.topic])}::jsonb)
            returning txid::text as txid`;

          const txid = inserted[0]?.txid;
          assert.ok(txid !== undefined);

          const moved = yield* Effect.forEach(gates, ([name, gate]) =>
            Effect.map(gate.unmoved([txid]), (unmoved) => [name, !unmoved] as const),
          );

          assert.deepEqual(
            moved.filter(([, wasMoved]) => wasMoved).map(([name]) => name),
            [write.wakes],
            `a write on ${write.topic[0]}`,
          );
        }

        const held = yield* sql<{ readonly txid: string }>`
          insert into sync_log (txid, table_name, key, topics)
          values (pg_current_xact_id()::text::bigint + 1000, 'task', '[{"id":"held"}]'::jsonb, ${JSON.stringify([[TOPIC.ACCOUNT, "a-1"]])}::jsonb)
          returning txid::text as txid`;

        const account = gates.find(([name]) => name === "account")?.[1];
        assert.ok(account !== undefined && held[0] !== undefined);

        assert.equal(
          yield* account.unmoved([held[0].txid]),
          false,
          "a change an older transaction holds back is looked at in its own table",
        );
      }),
  );
});
