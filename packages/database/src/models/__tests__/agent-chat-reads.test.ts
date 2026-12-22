import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openManagerAgent } from "../../testing/index.js";
import { markAgentRead, readAgentReadThrough, stampAgentSaid } from "../agent-chat-reads.js";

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

it.layer(getTestDB())("readAgentReadThrough", (it) => {
  it.effect("answers the member's own mark, never another member's on the same agent", () =>
    Effect.gen(function* () {
      const reader = yield* openAccount;
      const teammate = yield* openAccount;
      const manager = yield* openManagerAgent(reader);

      yield* markAgentRead(reader, manager.id, LATER);

      expect(yield* readAgentReadThrough(reader, manager.id)).toEqual(LATER);
      expect(yield* readAgentReadThrough(teammate, manager.id)).toBeNull();
    }),
  );
});
