import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { syncLog } from "../../schemas/sync-log.js";
import { TOPIC } from "../../sync/notification.js";
import { getTestDB } from "../../testing/index.js";
import { readSyncWindow, type SyncWindow, syncWindowOf } from "../sync-log.js";

const PAST = 9_000_000_000;

const ASK = {
  tables: ["task", "messages", "turns"],
  anyTopic: ["turns"],
  topics: [
    [TOPIC.WORKSPACE, "w-1"],
    [TOPIC.ACCOUNT, "a-1"],
    [TOPIC.REACH, "a-1"],
    [TOPIC.CONVERSATION, "c-1"],
  ],
} as const;

const HELD = [
  ["on-account", true],
  ["on-any-topic", false],
  ["on-conversation", true],
  ["on-reach", true],
  ["on-workspace", true],
] as const;

const HELD_TXIDS = [1, 2, 3, 4, 9].map((txid) => String(PAST + txid)).toSorted();

function heldOf(window: Pick<SyncWindow, "rows" | "txids">) {
  return {
    rows: window.rows
      .map((row) => [row.key[0]?.["id"], row.reached] as const)
      .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
    txids: [...window.txids].toSorted(),
  };
}

it.layer(getTestDB())("a sync window", (it) => {
  it.effect(
    "holds each row a reader's topic reaches on each kind of topic, and a row of a table read on any topic, and no other",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const logged = (
          txid: number,
          tableName: string,
          id: string,
          topics: readonly (readonly [string, string])[],
        ) => ({ txid: PAST + txid, tableName, key: [{ id }], topics });

        const rows = [
          logged(1, "task", "on-workspace", [[TOPIC.WORKSPACE, "w-1"]]),
          logged(2, "task", "on-account", [
            [TOPIC.ACCOUNT, "a-1"],
            [TOPIC.TASK, "t-9"],
          ]),
          logged(3, "task", "on-reach", [[TOPIC.REACH, "a-1"]]),
          logged(4, "messages", "on-conversation", [[TOPIC.CONVERSATION, "c-1"]]),
          logged(5, "turns", "on-any-topic", [[TOPIC.CONVERSATION, "c-2"]]),
          logged(6, "task", "elsewhere", [[TOPIC.WORKSPACE, "w-2"]]),
          logged(7, "task", "same-id-other-kind", [[TOPIC.TASK, "w-1"]]),
          logged(8, "agent", "unread-table", [[TOPIC.WORKSPACE, "w-1"]]),
          logged(9, "task", "on-workspace", [[TOPIC.WORKSPACE, "w-1"]]),
        ];

        yield* db
          .insert(syncLog)
          .values([...rows, logged(10, "task", "past-settled", [[TOPIC.WORKSPACE, "w-1"]])]);

        const expected = { rows: HELD, txids: HELD_TXIDS };

        assert.deepEqual(
          heldOf(yield* readSyncWindow({ past: PAST + 1, settled: PAST + 10, ...ASK })),
          expected,
          "the window the store reads",
        );

        assert.deepEqual(
          heldOf(
            syncWindowOf(
              rows.map(({ txid, tableName, key, topics }) => ({
                table: tableName,
                key,
                topics,
                txids: [String(txid)],
              })),
              ASK,
            ),
          ),
          expected,
          "the window a held read takes from the instance's tail",
        );
      }),
  );
});
