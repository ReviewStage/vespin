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
import {
  markTargetDone,
  markTargetRead,
  type ReadStateMark,
  readReadState,
  readReadStates,
} from "../read-state.js";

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

        yield* client`drop trigger thread_read_mirror on thread_read`;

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

        const logged = client`select count(*)::int as rows from sync_log where table_name = 'read_state'`;
        const before = yield* logged;

        yield* runBackfill;
        assert.deepEqual(yield* logged, before);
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

  it.effect("carries each write the release before makes, and undoes no mark made since", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const db = yield* memberDb(owner);
      const agentId = (yield* openManagerAgent(owner, yield* openWorkspace(owner))).id;

      const thread = {
        kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
        agentId,
        threadId: "t",
      } as const;

      const mark = readReadState(db, thread);

      const looked = (through: Date) =>
        client`insert into thread_read (user_id, agent_id, thread_kind, thread_id, read_through) values (${owner}, ${agentId}, 'manager_chat', 't', ${through})
          on conflict (user_id, agent_id, thread_kind, thread_id) do update set read_through = greatest(thread_read.read_through, excluded.read_through), marked_unread = false`;

      const markedUnread = (through: Date) =>
        client`insert into thread_read (user_id, agent_id, thread_kind, thread_id, read_through, marked_unread) values (${owner}, ${agentId}, 'manager_chat', 't', ${through}, true)
          on conflict (user_id, agent_id, thread_kind, thread_id) do update set read_through = excluded.read_through, marked_unread = true`;

      const done = (through: Date | null) =>
        client`insert into thread_read (user_id, agent_id, thread_kind, thread_id, done_through) values (${owner}, ${agentId}, 'manager_chat', 't', ${through})
          on conflict (user_id, agent_id, thread_kind, thread_id) do update set done_through = excluded.done_through`;

      yield* looked(at(2));
      assert.deepEqual(yield* mark, { ...BLANK, readThrough: at(2) });

      yield* markTargetRead(db, thread, at(9));
      yield* markTargetDone(db, thread, at(9));
      yield* looked(at(5));
      assert.deepEqual(yield* mark, { ...BLANK, readThrough: at(9), doneThrough: at(9) });

      yield* markedUnread(at(4));
      assert.deepEqual(yield* mark, { readThrough: at(4), markedUnread: true, doneThrough: at(9) });

      yield* done(at(10));
      assert.deepEqual(yield* mark, {
        readThrough: at(4),
        markedUnread: true,
        doneThrough: at(10),
      });

      yield* done(null);
      yield* looked(at(11));
      assert.deepEqual(yield* mark, { ...BLANK, readThrough: at(11) });

      yield* client`delete from agent where id = ${agentId}`;
      assert.deepEqual(yield* mark, BLANK);
    }),
  );
});
