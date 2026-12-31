import { expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { readState } from "../../schemas/read-state.js";
import { getTestDB, migrationStatements, openAccount, startTask } from "../../testing/index.js";

const MIGRATION = "20261231180012_task_read_to_read_state";

const EARLIER = new Date("2026-12-30T12:00:00Z");
const LATER = new Date("2026-12-30T12:30:00Z");

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

it.layer(getTestDB())("the task_read backfill of read_state", (it) => {
  it.effect("copies each member's mark, and keeps one written since, on every run", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const { id } = yield* startTask(owner, { name: "Invites" });
      const { id: never } = yield* startTask(owner, { name: "Billing export" });

      yield* sql`insert into task_read (user_id, task_id, read_through, marked_unread) values
        (${owner}, ${id}, ${EARLIER}, true),
        (${owner}, ${never}, null, true),
        (${teammate}, ${id}, ${EARLIER}, false)`;

      const marksOf = (userId: string) =>
        Database.use((db) => db.select().from(readState).where(eq(readState.userId, userId)));

      const mark = {
        targetKind: READ_STATE_TARGET.TASK,
        targetId: id,
        scopeId: "",
        readThrough: EARLIER,
        markedUnread: true,
        doneThrough: null,
      };

      yield* runBackfill;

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
