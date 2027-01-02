import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { BOOT_FAILURE, BOOT_PHASE, BOOT_STEP } from "@repo/features/agent-boot";
import { eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import { agentBootOf, beginAgentBoot, failAgentBoot } from "../agent-boot-store.js";

const MIGRATION = "20261231180555_agent_boot_state";

const BEGUN = new Date("2026-12-09T18:00:00.123Z");

const DEADLINE = new Date("2026-12-09T18:05:00.456Z");

const openAgent = Effect.gen(function* () {
  const userId = yield* openAccount;

  return yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
});

const insertedBefore = (agentId: string) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) =>
      sql`insert into agent_boot (agent_id, phase, phase_at, deadline_at, step) values (${agentId}, ${BOOT_PHASE.STARTING}, ${BEGUN}, ${DEADLINE}, ${BOOT_STEP.SANDBOX})`,
  );

const STARTING = {
  attempt: 1,
  phase: BOOT_PHASE.STARTING,
  phaseAt: BEGUN,
  deadlineAt: DEADLINE,
  failure: undefined,
  step: BOOT_STEP.SANDBOX,
};

it.layer(getTestDB())("a boot the release before writes in agent_boot", (it) => {
  it.effect("stands on its own agent through every move, and goes when the row does", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const agentId = yield* openAgent;
      const beside = yield* openAgent;

      yield* insertedBefore(agentId);
      assert.deepEqual(yield* agentBootOf(agentId), Option.some({ agentId, ...STARTING }));

      yield* sql`update agent_boot set phase = ${BOOT_PHASE.FAILED}, failure = ${BOOT_FAILURE.CHECKOUT_FAILED}, attempt = 2 where agent_id = ${agentId}`;
      assert.deepEqual(
        yield* agentBootOf(agentId),
        Option.some({
          agentId,
          ...STARTING,
          attempt: 2,
          phase: BOOT_PHASE.FAILED,
          failure: BOOT_FAILURE.CHECKOUT_FAILED,
        }),
      );

      yield* sql`delete from agent_boot where agent_id = ${agentId}`;
      assert.deepEqual(yield* agentBootOf(agentId), Option.none());
      assert.deepEqual(yield* agentBootOf(beside), Option.none());
    }),
  );

  it.effect("changes nothing once this release has moved the boot", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const agentId = yield* openAgent;
      yield* insertedBefore(agentId);
      yield* failAgentBoot(agentId, BOOT_FAILURE.NO_RESPONSE, DEADLINE);
      const failed = yield* agentBootOf(agentId);
      assert.equal(Option.getOrThrow(failed).phase, BOOT_PHASE.FAILED);

      yield* sql`update agent_boot set phase = ${BOOT_PHASE.READY} where agent_id = ${agentId}`;
      assert.deepEqual(yield* agentBootOf(agentId), failed);

      yield* sql`delete from agent_boot where agent_id = ${agentId}`;
      assert.deepEqual(yield* agentBootOf(agentId), failed);
    }),
  );

  it.effect("goes with its agent when that agent is deleted", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const agentId = yield* openAgent;
      yield* insertedBefore(agentId);
      yield* Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, agentId)));

      const left = yield* sql`select 1 from agent_boot where agent_id = ${agentId}`;
      assert.equal(left.length, 0);
    }),
  );

  it.effect("is copied by the migration, which keeps a newer boot when it runs again", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const copied = yield* openAgent;
      const newer = yield* openAgent;
      yield* insertedBefore(copied);
      yield* insertedBefore(newer);
      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ bootState: null })
          .where(inArray(agentTable.id, [copied, newer])),
      );
      yield* beginAgentBoot(newer, DEADLINE, undefined);

      yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`set local time zone 'America/New_York'`;
          yield* Effect.forEach(yield* migrationStatements(MIGRATION), (statement) =>
            sql.unsafe(statement),
          );
        }),
      );

      assert.deepEqual(yield* agentBootOf(copied), Option.some({ agentId: copied, ...STARTING }));
      assert.deepEqual(Option.getOrThrow(yield* agentBootOf(newer)).phaseAt, DEADLINE);
    }),
  );
});
