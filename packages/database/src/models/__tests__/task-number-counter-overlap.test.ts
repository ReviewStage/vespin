import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  createTask,
  getTestDB,
  migrationStatements,
  openAccount,
  openWorkspace,
} from "../../testing/index.js";

const MIGRATION = "20270101032459_organization_last_task_number";

const TAKERS = 12;

const CounterRowsSchema = Schema.Tuple([Schema.Struct({ last_number: Schema.Number })]);

const OrganizationRowsSchema = Schema.Tuple([Schema.Struct({ last_task_number: Schema.Number })]);

const takeAsLastRelease = (organizationId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql`
      insert into task_number_counter (organization_id, last_number) values (${organizationId}, 1)
      on conflict (organization_id) do update set last_number = task_number_counter.last_number + 1
      returning last_number
    `;

    return Schema.decodeUnknownSync(CounterRowsSchema)(rows)[0].last_number;
  });

const lastTaskNumber = (organizationId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql`select last_task_number from organization where id = ${organizationId}`;

    return Schema.decodeUnknownSync(OrganizationRowsSchema)(rows)[0].last_task_number;
  });

const openOwnedWorkspace = Effect.gen(function* () {
  const userId = yield* openAccount;

  return { userId, organizationId: yield* openWorkspace(userId) };
});

it.layer(getTestDB())("task numbers while the last release still serves", (it) => {
  it.effect("both releases take one sequence, starting with either and taking at once", () =>
    Effect.gen(function* () {
      const { userId, organizationId } = yield* openOwnedWorkspace;
      const other = yield* openOwnedWorkspace;

      const take = Effect.map(
        createTask(userId, { name: "Task", organizationId }),
        ({ number }) => number ?? assert.fail("the task has no number"),
      );

      expect(yield* take).toBe(1);
      expect(yield* takeAsLastRelease(organizationId)).toBe(2);
      expect(yield* takeAsLastRelease(organizationId)).toBe(3);
      expect(yield* take).toBe(4);

      const taken = yield* Effect.all(
        Array.from({ length: TAKERS }, (_, nth) =>
          nth % 2 === 0 ? take : takeAsLastRelease(organizationId),
        ),
        { concurrency: "unbounded" },
      );

      expect(taken.toSorted((a, b) => a - b)).toEqual(
        Array.from({ length: TAKERS }, (_, nth) => nth + 5),
      );
      expect(yield* takeAsLastRelease(other.organizationId)).toBe(1);
    }),
  );

  it.effect("the migration starts each workspace past its counter, and lowers none run again", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const counted = yield* openOwnedWorkspace;
      const uncounted = yield* openOwnedWorkspace;

      const migrate = Effect.flatMap(migrationStatements(MIGRATION), (statements) =>
        sql.withTransaction(
          Effect.forEach(statements, (statement) => sql.unsafe(statement), { discard: true }),
        ),
      );

      yield* sql`drop trigger task_number_counter_from_organization on task_number_counter`;
      yield* sql`insert into task_number_counter values (${counted.organizationId}, 41)`;
      yield* migrate;

      expect(yield* lastTaskNumber(counted.organizationId)).toBe(41);
      expect(yield* lastTaskNumber(uncounted.organizationId)).toBe(0);

      yield* createTask(counted.userId, { name: "Task", organizationId: counted.organizationId });
      yield* migrate;

      expect(yield* lastTaskNumber(counted.organizationId)).toBe(42);
      expect(yield* takeAsLastRelease(counted.organizationId)).toBe(43);
    }),
  );
});
