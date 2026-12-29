import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { turns } from "../../schemas/storage.js";
import { getTestDB, planOf } from "../../testing/index.js";
import { hasStartedTurn, startedTurn } from "../turn-standing.js";

it.layer(getTestDB())("started turns", (it) => {
  it.effect("are found through the open turns' index in a cached statement's plan", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const started = db.select({ id: turns.id }).from(turns).where(startedTurn());

      expect(yield* planOf(started.toSQL().sql)).toMatch(/\bturns_open_deadline\b/);
    }),
  );

  it.effect("lead to their agents by conversation, without reading the other agents", () =>
    Effect.gen(function* () {
      const db = yield* Database;

      const working = db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(hasStartedTurn(agentTable.conversationId));

      const plan = yield* planOf(working.toSQL().sql);

      expect(plan).toMatch(/\bturns_open_deadline\b/);
      expect(plan).toMatch(/\bagent_conversation\b/);
      expect(plan).toMatch(/Index Cond: \(conversation_id = ANY/);
    }),
  );
});
