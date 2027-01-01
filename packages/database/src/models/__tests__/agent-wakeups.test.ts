import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Exit, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { AgentWakeupStateSchema } from "../../agent-wakeup-state.js";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  agentWakeupBooked,
  bookAgentWakeup,
  cancelAgentWakeup,
  cancelAgentWakeupMatching,
  deleteAgentWakeup,
  moveAgentWakeup,
  overdueAgentWakeups,
  standingAgentWakeup,
} from "../agent-wakeups.js";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "../due-checks.js";

const NOW = Date.UTC(2026, 11, 31, 12);
const MINUTE = 60_000;

const at = (minutes: number) => new Date(NOW + minutes * MINUTE);

const openAgent = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

  return { userId, agentId };
});

const wakeupOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ dueAt: agentTable.wakeupDueAt, state: agentTable.wakeupState })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    return row;
  });

const NO_WAKEUP = { dueAt: null, state: null };

const overdueAmong = (ids: readonly string[], since: Date, before: Date) =>
  Effect.map(overdueAgentWakeups(since, before, 1_000), (rows) =>
    rows.filter((row) => ids.includes(row.id)).map((row) => row.id),
  );

it.layer(getTestDB())("an agent's wakeup", (it) => {
  it.effect("stands on its agent's row, and booking again replaces it under a new id", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const armed: DueCheck[] = [];
      const { userId, agentId } = yield* openAgent;

      const booking = (minutes: number, prompt: string) =>
        bookAgentWakeup(agentId, { at: at(minutes), prompt }).pipe(
          Effect.provideService(DueCheckListener, {
            heard: (check) => Effect.sync(() => void armed.push(check)),
          }),
        );

      const first = yield* booking(5, "Read the checks.");
      const second = yield* booking(10, "Read the review.");

      expect(second).not.toBe(first);
      expect(armed).toEqual([
        { kind: DUE_CHECK_KIND.AGENT_WAKEUP, id: first, dueAt: at(5).getTime() },
        { kind: DUE_CHECK_KIND.AGENT_WAKEUP, id: second, dueAt: at(10).getTime() },
      ]);
      expect(yield* wakeupOf(agentId)).toEqual({
        dueAt: at(10),
        state: { id: second, prompt: "Read the review.", createdAt: at(0).toISOString() },
      });

      expect(yield* standingAgentWakeup(first)).toEqual(Option.none());
      expect(yield* standingAgentWakeup(second)).toEqual(
        Option.some({ id: second, agentId, userId, prompt: "Read the review." }),
      );

      yield* deleteAgentWakeup(first);
      yield* moveAgentWakeup(first, at(60));
      expect((yield* wakeupOf(agentId))?.dueAt).toEqual(at(10));

      yield* deleteAgentWakeup(second);
      expect(yield* wakeupOf(agentId)).toEqual(NO_WAKEUP);
    }),
  );

  it.effect("keeps its prompt and takes a new id when it is moved to be tried again", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const { agentId } = yield* openAgent;
      const id = yield* bookAgentWakeup(agentId, { at: at(5), prompt: 'Read "the checks".' });

      yield* moveAgentWakeup(id, at(180));

      const moved = yield* wakeupOf(agentId);
      expect(moved).toEqual({
        dueAt: at(180),
        state: {
          id: expect.not.stringMatching(id),
          prompt: 'Read "the checks".',
          createdAt: at(0).toISOString(),
        },
      });
      expect(yield* standingAgentWakeup(id)).toEqual(Option.none());
      expect(Option.isSome(yield* standingAgentWakeup(moved?.state?.id ?? ""))).toBe(true);
    }),
  );

  it.effect("is canceled outright, or only where its prompt matches", () =>
    Effect.gen(function* () {
      const { agentId } = yield* openAgent;
      const id = yield* bookAgentWakeup(agentId, { at: at(5), prompt: "Read the checks." });

      expect(yield* cancelAgentWakeupMatching(agentId, (prompt) => prompt === "Rest.")).toBe(false);
      expect(yield* agentWakeupBooked(agentId, at(5))).toBe(true);
      expect(yield* agentWakeupBooked(agentId, at(6))).toBe(false);

      expect(yield* cancelAgentWakeupMatching(agentId, (prompt) => prompt.includes("checks"))).toBe(
        true,
      );
      expect(yield* wakeupOf(agentId)).toEqual(NO_WAKEUP);
      expect(yield* cancelAgentWakeupMatching(agentId, () => true)).toBe(false);

      yield* bookAgentWakeup(agentId, { at: at(5), prompt: "Read the checks." });
      yield* cancelAgentWakeup(agentId);
      expect(yield* wakeupOf(agentId)).toEqual(NO_WAKEUP);
      expect(yield* standingAgentWakeup(id)).toEqual(Option.none());
    }),
  );

  it.effect("is swept soonest first inside the window, and never for an archived agent", () =>
    Effect.gen(function* () {
      const bookedAt = (minutes: number) =>
        Effect.gen(function* () {
          const { agentId } = yield* openAgent;
          const id = yield* bookAgentWakeup(agentId, { at: at(minutes), prompt: "Read." });

          return { agentId, id };
        });

      const later = yield* bookedAt(20);
      const sooner = yield* bookedAt(10);
      const tooOld = yield* bookedAt(-90);
      const notYet = yield* bookedAt(30);
      const archived = yield* bookedAt(15);

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ archivedAt: at(0) })
          .where(eq(agentTable.id, archived.agentId)),
      );

      const ids = [later, sooner, tooOld, notYet, archived].map(({ id }) => id);

      expect(yield* overdueAmong(ids, at(-60), at(30))).toEqual([sooner.id, later.id]);
      expect(yield* standingAgentWakeup(archived.id)).toEqual(Option.none());
    }),
  );

  it.effect("is neither read nor changed through another workspace's agent", () =>
    Effect.gen(function* () {
      const mine = yield* openAgent;
      const theirs = yield* openAgent;
      const myId = yield* bookAgentWakeup(mine.agentId, { at: at(5), prompt: "Mine." });

      expect(yield* agentWakeupBooked(theirs.agentId, at(0))).toBe(false);
      expect(yield* cancelAgentWakeupMatching(theirs.agentId, () => true)).toBe(false);

      const theirId = yield* bookAgentWakeup(theirs.agentId, { at: at(5), prompt: "Theirs." });
      const theirWakeup = yield* wakeupOf(theirs.agentId);

      expect(yield* standingAgentWakeup(myId)).toEqual(
        Option.some({ id: myId, agentId: mine.agentId, userId: mine.userId, prompt: "Mine." }),
      );

      yield* moveAgentWakeup(myId, at(60));
      yield* cancelAgentWakeup(mine.agentId);

      expect(yield* wakeupOf(theirs.agentId)).toEqual(theirWakeup);
      expect(Option.isSome(yield* standingAgentWakeup(theirId))).toBe(true);
    }),
  );

  it.effect("fails to book for an agent that is gone, and to read a state that is not whole", () =>
    Effect.gen(function* () {
      const gone = bookAgentWakeup(randomUUID(), { at: at(5), prompt: "Read the checks." });
      expect(Exit.isFailure(yield* Effect.exit(gone))).toBe(true);

      const { agentId } = yield* openAgent;
      const id = yield* bookAgentWakeup(agentId, { at: at(5), prompt: "Read the checks." });
      const whole = { id, prompt: "Read the checks.", createdAt: at(0).toISOString() };
      const decoded = Schema.decodeUnknownEffect(AgentWakeupStateSchema);

      expect(yield* decoded(whole)).toEqual({ ...whole, createdAt: at(0) });

      for (const broken of [
        { ...whole, id: undefined },
        { ...whole, prompt: 1 },
        { ...whole, createdAt: "yesterday" },
      ]) {
        expect((yield* Effect.flip(decoded(broken)))._tag).toBe("SchemaError");
      }

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ wakeupState: { ...whole, createdAt: "yesterday" } })
          .where(eq(agentTable.id, agentId)),
      );
      expect((yield* Effect.flip(standingAgentWakeup(id)))._tag).toBe("SchemaError");
    }),
  );
});
