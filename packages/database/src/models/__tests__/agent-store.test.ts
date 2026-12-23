import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { createAgent, readAgent } from "../agent-store.js";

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

  it.effect("references the agent it started from until that agent is deleted", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const userId = yield* openAccount;
      const workspaceId = yield* openWorkspace(userId);
      const source = yield* openAgentOnOwnTask(userId, workspaceId);

      const startFrom = (agentId: string) =>
        createAgent(userId, {
          taskId: null,
          workspaceId,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          startedFrom: { agentId, steps: 1, totalSteps: 1 },
        }).pipe(Effect.map((started) => Option.getOrThrow(started).agent.id));

      const referenceOf = (agentId: string) =>
        db
          .select({ from: agentTable.startedFromAgentId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

      const fork = yield* startFrom(source);
      assert.deepEqual(yield* referenceOf(fork), [{ from: source }]);

      yield* db.delete(agentTable).where(eq(agentTable.id, source));
      assert.deepEqual(yield* referenceOf(fork), [{ from: null }]);
      const kept = Option.getOrThrow(yield* readAgent(userId, fork)).startedFrom;
      assert.equal(kept?.agentId, source);

      const late = yield* startFrom(source);
      assert.deepEqual(yield* referenceOf(late), [{ from: null }]);
    }),
  );
});
