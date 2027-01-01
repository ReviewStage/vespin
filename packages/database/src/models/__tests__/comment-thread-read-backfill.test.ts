import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { getTestDB, migrationStatements, openAccount, openWorkspace } from "../../testing/index.js";
import { markTargetRead, readReadState } from "../read-state.js";

const MIGRATION = "20261231180146_comment_thread_read_undeclare";

const EARLIER = new Date("2026-12-20T12:00:00Z");
const BETWEEN = new Date("2026-12-20T12:15:00Z");
const LATER = new Date("2026-12-20T12:30:00Z");

const runMigration = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  yield* Effect.forEach(yield* migrationStatements(MIGRATION), (statement) =>
    client.unsafe(statement),
  );
});

const openThread = (owner: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const workspace = yield* openWorkspace(owner);
    const threadId = randomUUID();

    yield* sql`insert into description_comment_thread (id, workspace_id, page_id, page_version, scope, quote, section, status, revision, created_at, updated_at)
      values (${threadId}, ${workspace}, ${randomUUID()}, 1, 'block', '', '', 'open', 1, now(), now())`;

    return threadId;
  });

it.layer(getTestDB())("the backfill of comment_thread_read into read_state", (it) => {
  it.effect("copies each reader's mark as it stands, and a second run moves no newer mark", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const threadId = yield* openThread(owner);
      const on = { kind: READ_STATE_TARGET.COMMENT_THREAD, id: threadId } as const;

      yield* sql`drop trigger comment_thread_read_mirror on comment_thread_read`;
      yield* sql`insert into comment_thread_read (user_id, thread_id, read_through, marked_unread)
        values (${owner}, ${threadId}, ${EARLIER}, true), (${teammate}, ${threadId}, null, true)`;

      const logged = sql`select count(*)::int as rows from sync_log where table_name = 'read_state'`;
      const before = yield* logged;

      yield* runMigration;
      expect(yield* logged).toEqual(before);

      const ownerDb = yield* memberDb(owner);
      const teammateDb = yield* memberDb(teammate);
      expect(yield* readReadState(ownerDb, on)).toEqual({
        readThrough: EARLIER,
        markedUnread: true,
        doneThrough: null,
      });
      expect(yield* readReadState(teammateDb, on)).toEqual({
        readThrough: null,
        markedUnread: true,
        doneThrough: null,
      });

      yield* markTargetRead(ownerDb, on, LATER);
      yield* runMigration;

      expect(yield* readReadState(ownerDb, on)).toEqual({
        readThrough: LATER,
        markedUnread: false,
        doneThrough: null,
      });
    }),
  );

  it.effect("carries each write the release before makes, and undoes no mark made since", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const db = yield* memberDb(owner);
      const threadId = yield* openThread(owner);
      const on = { kind: READ_STATE_TARGET.COMMENT_THREAD, id: threadId } as const;

      const looked = (through: Date) =>
        sql`insert into comment_thread_read (user_id, thread_id, read_through) values (${owner}, ${threadId}, ${through})
          on conflict (user_id, thread_id) do update set read_through = greatest(comment_thread_read.read_through, excluded.read_through), marked_unread = false`;

      const markedUnread = sql`insert into comment_thread_read (user_id, thread_id, marked_unread) values (${owner}, ${threadId}, true)
        on conflict (user_id, thread_id) do update set marked_unread = true`;

      yield* looked(EARLIER);
      expect(yield* readReadState(db, on)).toEqual({
        readThrough: EARLIER,
        markedUnread: false,
        doneThrough: null,
      });

      yield* markTargetRead(db, on, LATER);
      yield* markedUnread;
      expect(yield* readReadState(db, on)).toEqual({
        readThrough: LATER,
        markedUnread: true,
        doneThrough: null,
      });

      yield* looked(BETWEEN);
      expect(yield* readReadState(db, on)).toEqual({
        readThrough: LATER,
        markedUnread: false,
        doneThrough: null,
      });

      yield* sql`delete from description_comment_thread where id = ${threadId}`;
      expect(yield* sql`select 1 from read_state where target_id = ${threadId}`).toEqual([]);
    }),
  );
});
