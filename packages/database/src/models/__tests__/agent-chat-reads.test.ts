import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openManagerAgent } from "../../testing/index.js";
import { stampAgentSaid } from "../agent-chat-reads.js";

const EARLIER = new Date("2026-12-10T18:00:00Z");

const LATER = new Date("2026-12-10T18:00:05Z");

it.layer(getTestDB())("stampAgentSaid", (it) => {
  it.effect("a stamp landing late never moves saidAt back past a newer one", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner);

      yield* stampAgentSaid(manager.id, LATER);
      yield* stampAgentSaid(manager.id, EARLIER);

      const [row] = yield* Effect.flatMap(Database, (db) =>
        db
          .select({ saidAt: agentTable.saidAt })
          .from(agentTable)
          .where(eq(agentTable.id, manager.id)),
      );

      assert.deepEqual(row?.saidAt, LATER);
    }),
  );
});
