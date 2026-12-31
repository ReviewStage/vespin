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
const LATER = new Date("2026-12-20T12:30:00Z");

const runMigration = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  yield* Effect.forEach(yield* migrationStatements(MIGRATION), (statement) =>
    client.unsafe(statement),
  );
});

it.layer(getTestDB())("the backfill of comment_thread_read into read_state", (it) => {
  it.effect("copies each reader's mark as it stands, and a second run moves no newer mark", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const threadId = randomUUID();
      const on = { kind: READ_STATE_TARGET.COMMENT_THREAD, id: threadId } as const;

      yield* sql`insert into description_comment_thread (id, workspace_id, page_id, page_version, scope, quote, section, status, revision, created_at, updated_at)
        values (${threadId}, ${workspace}, ${randomUUID()}, 1, 'block', '', '', 'open', 1, now(), now())`;
      yield* sql`insert into comment_thread_read (user_id, thread_id, read_through, marked_unread)
        values (${owner}, ${threadId}, ${EARLIER}, true), (${teammate}, ${threadId}, null, true)`;

      yield* runMigration;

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
});
