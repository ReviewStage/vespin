import { expect, it } from "@effect/vitest";
import { DateTime, Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memory } from "../../schemas/memory.js";
import { SYNC_TABLES } from "../../sync/tables.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openWorkspace,
  syncDrift,
} from "../../testing/index.js";

const MIGRATION = "20261231185527_memory_recall_columns";

it.layer(getTestDB())("the memory recall backfill", (it) => {
  it.effect(
    "fills each memory from its own logged recalls once however often it runs, and carries over a recall the release before logs after it",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const client = yield* SqlClient.SqlClient;
        const workspaceId = yield* openWorkspace(yield* openAccount);
        const elsewhere = yield* openWorkspace(yield* openAccount);

        const [clock] = yield* client<{ readonly now: string }>`select now()::text as now`;
        const today = DateTime.removeTime(DateTime.makeUnsafe(clock?.now ?? ""));

        const at = (daysAgo: number) =>
          DateTime.toDate(DateTime.add(DateTime.subtract(today, { days: daysAgo }), { hours: 1 }));

        const day = (daysAgo: number) => at(daysAgo).toISOString().slice(0, 10);

        const kept = { createdAt: at(90), updatedAt: at(90) };

        const [recalled, longAgo, never, others] = yield* db
          .insert(memory)
          .values([
            { ...kept, organizationId: workspaceId, text: "Recalled lately." },
            { ...kept, organizationId: workspaceId, text: "Recalled long ago." },
            { ...kept, organizationId: workspaceId, text: "Never recalled." },
            { ...kept, organizationId: elsewhere, text: "Another workspace's." },
          ])
          .returning({ id: memory.id });

        const log = (organizationId: string, id: string | undefined, recalledAt: Date) =>
          client`insert into memory_recall (organization_id, memory_id, recalled_at)
            values (${organizationId}, ${id ?? ""}, ${recalledAt.toISOString()}::timestamptz)`;

        const migrate = Effect.gen(function* () {
          const statements = yield* migrationStatements(MIGRATION);

          yield* client.withTransaction(
            Effect.forEach(statements, (statement) => client.unsafe(statement), { discard: true }),
          );
        });

        const held = Effect.map(
          db
            .select({ id: memory.id, last: memory.lastRecalledAt, counts: memory.recallCounts })
            .from(memory),
          (rows) =>
            [recalled, longAgo, never, others].map((kept) => {
              const row = rows.find(({ id }) => id === kept?.id);

              return [row?.last ?? null, row?.counts ?? null];
            }),
        );

        yield* client`alter table memory_recall disable trigger memory_recall_carry`;
        yield* log(workspaceId, recalled?.id, at(30));
        yield* log(workspaceId, recalled?.id, at(29));
        yield* log(workspaceId, recalled?.id, at(2));
        yield* log(workspaceId, recalled?.id, at(2));
        yield* log(workspaceId, longAgo?.id, at(45));
        yield* log(elsewhere, others?.id, at(1));

        yield* migrate;

        const filled = [
          [at(2), { [day(29)]: 1, [day(2)]: 2 }],
          [at(45), {}],
          [null, null],
          [at(1), { [day(1)]: 1 }],
        ];

        expect(yield* held).toEqual(filled);

        yield* migrate;

        expect(yield* held).toEqual(filled);

        yield* log(workspaceId, recalled?.id, at(0));
        yield* log(workspaceId, never?.id, at(0));
        yield* log(workspaceId, never?.id, at(0));

        const carried = [
          [at(0), { [day(29)]: 1, [day(2)]: 2, [day(0)]: 1 }],
          [at(45), {}],
          [at(0), { [day(0)]: 2 }],
          [at(1), { [day(1)]: 1 }],
        ];

        expect(yield* held).toEqual(carried);

        yield* migrate;

        expect(yield* held).toEqual(carried);
        expect(yield* syncDrift(SYNC_TABLES)).toEqual([]);
      }),
  );
});
