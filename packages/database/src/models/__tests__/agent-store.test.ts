import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { readAgent } from "../agent-store.js";

it.layer(getTestDB())("an agent's start", (it) => {
  it.effect("reads a fork that names its source's drive as unable to reach its source", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const fork = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      const started = { agentId: randomUUID(), steps: 2, totalSteps: 3, sandbox: "drive-owner" };

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ startedFrom: sql`${JSON.stringify(started)}::jsonb` })
          .where(eq(agentTable.id, fork)),
      );

      const read = Option.getOrThrow(yield* readAgent(userId, fork)).startedFrom;

      assert.deepEqual(read, {
        agentId: started.agentId,
        steps: 2,
        totalSteps: 3,
        sourceUnreachable: true,
      });
    }),
  );
});
