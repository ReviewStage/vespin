import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { markTargetRead, type ReadStateMark, readReadStates } from "../read-state.js";

const MIGRATION = "20261231180117_thread_read_to_read_state";

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 30, 12, minutes));

const BLANK: ReadStateMark = { readThrough: null, markedUnread: false, doneThrough: null };

const MARKS = {
  read: { ...BLANK, readThrough: at(1) },
  unread: { ...BLANK, readThrough: at(2), markedUnread: true },
  done: { readThrough: at(4), markedUnread: false, doneThrough: at(3) },
  untouched: BLANK,
} satisfies Record<string, ReadStateMark>;

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

it.layer(getTestDB())("the move of thread_read into read_state", (it) => {
  it.effect(
    "copies every mark of each member as it stands, and a second run leaves the marks made since",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const agentId = (yield* openManagerAgent(owner, yield* openWorkspace(owner))).id;

        const insert = (userId: string, threadId: string, mark: ReadStateMark) =>
          client`insert into thread_read (user_id, agent_id, thread_kind, thread_id, read_through, marked_unread, done_through) values (${userId}, ${agentId}, 'manager_chat', ${threadId}, ${mark.readThrough}, ${mark.markedUnread}, ${mark.doneThrough})`;

        for (const [threadId, mark] of Object.entries(MARKS)) yield* insert(owner, threadId, mark);
        yield* insert(other, "read", MARKS.unread);

        const threadOf = (threadId: string) => ({
          kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
          agentId,
          threadId,
        });

        const marksOf = (userId: string) =>
          Effect.flatMap(memberDb(userId), (db) =>
            readReadStates(db, Object.keys(MARKS).map(threadOf)),
          );

        yield* runBackfill;
        assert.deepEqual(yield* marksOf(owner), Object.values(MARKS));
        assert.deepEqual(yield* marksOf(other), [MARKS.unread, BLANK, BLANK, BLANK]);

        yield* markTargetRead(yield* memberDb(owner), threadOf("unread"), at(9));
        yield* runBackfill;
        assert.deepEqual(yield* marksOf(owner), [
          MARKS.read,
          { ...BLANK, readThrough: at(9) },
          MARKS.done,
          BLANK,
        ]);
      }),
  );
});
