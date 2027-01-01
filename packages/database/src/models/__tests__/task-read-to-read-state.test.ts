import { expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { readState } from "../../schemas/read-state.js";
import { getTestDB, migrationStatements, openAccount, startTask } from "../../testing/index.js";
import { markTargetRead, markTargetUnread } from "../read-state.js";

const MIGRATION = "20261231180012_task_read_to_read_state";

const EARLIER = new Date("2026-12-30T12:00:00Z");
const BETWEEN = new Date("2026-12-30T12:15:00Z");
const LATER = new Date("2026-12-30T12:30:00Z");

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* client.withTransaction(
    Effect.forEach(statements, (statement) => client.unsafe(statement)),
  );
});

const marksOf = (userId: string) =>
  Database.use((db) => db.select().from(readState).where(eq(readState.userId, userId)));

const loggedMarks = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  return yield* sql`select txid from sync_log where table_name = 'read_state'`;
});

it.layer(getTestDB())("the task_read backfill of read_state", (it) => {
  it.effect("copies each member's mark, and keeps one written since, on every run", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const { id } = yield* startTask(owner, { name: "Invites" });
      const { id: never } = yield* startTask(owner, { name: "Billing export" });

      yield* sql`drop trigger task_read_mirror on task_read`;
      yield* sql`insert into task_read (user_id, task_id, read_through, marked_unread) values
        (${owner}, ${id}, ${EARLIER}, true),
        (${owner}, ${never}, null, true),
        (${teammate}, ${id}, ${EARLIER}, false)`;

      const mark = {
        targetKind: READ_STATE_TARGET.TASK,
        targetId: id,
        scopeId: "",
        readThrough: EARLIER,
        markedUnread: true,
        doneThrough: null,
      };

      yield* runBackfill;

      expect(yield* loggedMarks).toEqual([]);
      expect(yield* marksOf(owner)).toEqual(
        expect.arrayContaining([
          { ...mark, userId: owner },
          { ...mark, userId: owner, targetId: never, readThrough: null },
        ]),
      );
      expect(yield* marksOf(owner)).toHaveLength(2);
      expect(yield* marksOf(teammate)).toEqual([
        { ...mark, userId: teammate, markedUnread: false },
      ]);

      const read = { readThrough: LATER, markedUnread: false };
      yield* Database.use((db) =>
        db
          .update(readState)
          .set(read)
          .where(and(eq(readState.userId, owner), eq(readState.targetId, id))),
      );
      yield* runBackfill;

      expect(yield* marksOf(owner)).toEqual(
        expect.arrayContaining([
          { ...mark, ...read, userId: owner },
          { ...mark, userId: owner, targetId: never, readThrough: null },
        ]),
      );
    }),
  );
});

it.layer(getTestDB())("the previous release's write to task_read", (it) => {
  it.effect("is carried over and synced, and leaves alone what it did not change", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const reader = yield* memberDb(owner);
      const { id } = yield* startTask(owner, { name: "Invites" });
      const target = { kind: READ_STATE_TARGET.TASK, id };

      const mark = Effect.map(marksOf(owner), (rows) =>
        rows.map(({ readThrough, markedUnread }) => [readThrough, markedUnread]),
      );

      yield* sql`insert into task_read (user_id, task_id, marked_unread) values (${owner}, ${id}, true)`;
      expect(yield* mark).toEqual([[null, true]]);
      expect(yield* loggedMarks).toHaveLength(1);

      yield* sql`update task_read set read_through = ${EARLIER}, marked_unread = false where task_id = ${id}`;
      expect(yield* mark).toEqual([[EARLIER, false]]);
      expect(yield* loggedMarks).toHaveLength(2);

      yield* markTargetRead(reader, target, LATER);
      yield* markTargetUnread(reader, target);
      yield* sql`update task_read set read_through = ${BETWEEN} where task_id = ${id}`;
      expect(yield* mark).toEqual([[LATER, true]]);

      yield* sql`delete from task where id = ${id}`;
      expect(yield* mark).toEqual([]);
    }),
  );
});
