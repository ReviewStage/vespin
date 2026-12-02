import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { archiveAgent, createAgent, readAgent } from "@repo/database/models/agent-store";
import { createTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { Effect, Option } from "effect";
import { standingOfAgent, TOOL_GATE } from "./gates.js";

/**
 * An agent a Manager started reaches people through that Manager alone,
 * its own doors to them shut, for as long as the Manager can still be
 * reached. Over a real dialect; synthetic accounts and agents.
 */

it.layer(getTestDB())("the doors of an agent a Manager started", (it) => {
  it.effect("stay shut while its Manager stands, and open once the Manager is archived", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const member = `user-${randomUUID()}`;
      yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });
      const organizationId = yield* openWorkspace(member);
      const manager = yield* openManagerAgent(member, organizationId);
      const task = yield* createTask(member, { organizationId });

      const worker = Option.getOrThrow(
        yield* createAgent(member, {
          taskId: task.id,
          descriptionSnapshot: null,
          prompt: "Fix the flaky test.",
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          startedByAgentId: manager.id,
        }),
      ).agent;

      const opensOwnDoors = Effect.flatMap(readAgent(member, worker.id), (read) =>
        Effect.map(standingOfAgent(read), (standing) => standing.open.has(TOOL_GATE.UNMANAGED)),
      );

      assert.equal(yield* opensOwnDoors, false);
      yield* archiveAgent(member, manager.id, true);
      assert.equal(yield* opensOwnDoors, true);
    }),
  );
});
