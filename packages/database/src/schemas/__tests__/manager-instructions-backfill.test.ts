import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import {
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { agentTable } from "../agent.js";
import { user } from "../auth.js";

/**
 * manager-instructions-backfill.test.ts -- the migration's fill of every
 * Chief of Staff with no instructions yet with its starter ones, its
 * member's name written in: run over a workspace whose owner's Chief has
 * none, a member's Chief whose name is blank, a Chief whose instructions
 * were already written, and a shared Manager. Synthetic accounts and rows.
 */

const MIGRATION = "20261202184548_manager_instructions";

/** The statement that fills the Chiefs, the one of the migration's that runs again over a migrated database. */
const FILL = 'UPDATE "agent" SET "instructions"';

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

const fill = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);
  const filling = statements.filter((statement) => statement.includes(FILL));

  assert.equal(filling.length, 1);
  yield* Effect.forEach(filling, (statement) => sql.unsafe(statement));
});

it.layer(getTestDB())("the manager instructions migration", (it) => {
  it.effect(
    "fills each Chief of Staff with none with its starter instructions, naming its member, and leaves written ones and shared Managers be",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const ada = yield* openAccount("Ada Lovelace");
        const blank = yield* openAccount(" ");
        const grace = yield* openAccount("Grace Hopper");
        const workspaceId = yield* openWorkspace(ada);
        yield* joinWorkspace(workspaceId, blank);
        yield* joinWorkspace(workspaceId, grace);
        const adas = yield* openChiefOfStaff(ada, workspaceId);
        const blanks = yield* openChiefOfStaff(blank, workspaceId);
        const graces = yield* openChiefOfStaff(grace, workspaceId);
        const shared = yield* openManagerAgent(ada, workspaceId);

        yield* db
          .update(agentTable)
          .set({ instructions: "Keep me posted." })
          .where(eq(agentTable.id, graces.id));

        yield* fill;

        const rows = yield* db
          .select({ id: agentTable.id, instructions: agentTable.instructions })
          .from(agentTable)
          .where(inArray(agentTable.id, [adas.id, blanks.id, graces.id, shared.id]));

        assert.deepEqual(
          new Map(rows.map((row) => [row.id, row.instructions])),
          new Map([
            [
              adas.id,
              "You're Ada Lovelace's point person. You set up the team's Managers, hand work to them, and check in on how things are going.",
            ],
            [
              blanks.id,
              "You're this member's point person. You set up the team's Managers, hand work to them, and check in on how things are going.",
            ],
            [graces.id, "Keep me posted."],
            [shared.id, null],
          ]),
        );
      }),
  );
});
