import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memory } from "../../schemas/memory.js";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import { logMemoryRecalls, tallyMemoryRecalls } from "../memory-recall-store.js";

const KEPT_AT = new Date("2026-11-01T00:00:00.000Z");

const openMemories = (count: number) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const workspaceId = yield* openWorkspace(yield* openAccount);

    const rows = yield* db
      .insert(memory)
      .values(
        Array.from({ length: count }, (_, at) => ({
          organizationId: workspaceId,
          text: `Fact number ${at}.`,
          createdAt: KEPT_AT,
          updatedAt: KEPT_AT,
        })),
      )
      .returning({ id: memory.id });

    return { workspaceId, ids: rows.map((row) => row.id) };
  });

const countsOf = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({ counts: memory.recallCounts })
      .from(memory)
      .where(eq(memory.id, id));

    return rows[0]?.counts;
  });

it.layer(getTestDB())("a memory's recalls", (it) => {
  it.effect("count by UTC day, and a day out of the last 30 is neither counted nor kept", () =>
    Effect.gen(function* () {
      const {
        workspaceId,
        ids: [id = "", untouched = ""],
      } = yield* openMemories(2);

      const recalledAt = (instant: string) =>
        Effect.andThen(
          TestClock.setTime(Date.parse(instant)),
          logMemoryRecalls(workspaceId, [id, id.toUpperCase()]),
        );

      const tally = Effect.map(tallyMemoryRecalls(workspaceId, [id]), (tallies) => tallies.get(id));

      yield* recalledAt("2026-11-10T23:59:59.000Z");
      yield* recalledAt("2026-11-11T00:00:00.000Z");
      yield* recalledAt("2026-11-11T12:00:00.000Z");

      expect(yield* countsOf(id)).toEqual({ "2026-11-10": 1, "2026-11-11": 2 });

      yield* TestClock.setTime(Date.parse("2026-12-10T08:00:00.000Z"));

      expect(yield* tally).toEqual({
        recalls30d: 2,
        lastRecalledAt: Date.parse("2026-11-11T12:00:00.000Z"),
      });

      yield* recalledAt("2026-12-10T09:00:00.000Z");

      expect(yield* countsOf(id)).toEqual({ "2026-11-11": 2, "2026-12-10": 1 });
      expect(yield* tally).toEqual({
        recalls30d: 3,
        lastRecalledAt: Date.parse("2026-12-10T09:00:00.000Z"),
      });
      expect(yield* countsOf(untouched)).toBeNull();
    }),
  );

  it.effect("made at once are every one counted, whatever order they name the memories in", () =>
    Effect.gen(function* () {
      const { workspaceId, ids } = yield* openMemories(8);
      const reversed = [...ids].reverse();
      yield* TestClock.setTime(Date.parse("2026-12-10T09:00:00.000Z"));

      yield* Effect.forEach(
        Array.from({ length: 40 }, (_, at) => (at % 2 === 0 ? ids : reversed)),
        (named) => logMemoryRecalls(workspaceId, named),
        { concurrency: "unbounded", discard: true },
      );

      const tallies = yield* tallyMemoryRecalls(workspaceId, ids);

      expect(ids.map((id) => tallies.get(id)?.recalls30d)).toEqual(ids.map(() => 40));
    }),
  );

  it.effect("are refused where the stored counts are not whole numbers by day", () =>
    Effect.gen(function* () {
      const db = yield* Database;

      const {
        workspaceId,
        ids: [id = ""],
      } = yield* openMemories(1);

      for (const recallCounts of [{ yesterday: 1 }, { "2026-12-10": 1.5 }, { "2026-12-10": -1 }]) {
        yield* db.update(memory).set({ recallCounts }).where(eq(memory.id, id));

        expect((yield* Effect.flip(tallyMemoryRecalls(workspaceId, [id])))._tag).toBe(
          "SchemaError",
        );
      }
    }),
  );
});
