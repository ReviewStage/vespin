import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND, type AgentKind } from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, joinWorkspace, openRunningTurn, openWorkspace } from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import { turnAsker } from "../turn-asker.js";

/**
 * Who asked for an agent's turn under way, read through `turnAsker` over a
 * real dialect: the member whose line opened the newest turn, never one who
 * steered it after; the creator of the automation whose run opened it, and
 * the starter of the agent whose report did, though an ask naming no one
 * waits on the starter where another Manager's line did; the starter where
 * an automation no longer standing opened it or its opener has since left
 * the workspace;
 * and nothing of the conversation for another account. A Manager's start in
 * a turn no member opened is for the member who last wrote to it.
 *
 * Synthetic accounts, workspaces, and agents throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** An agent of the kind given the account started on the workspace, on no task. */
const openAgent = (userId: string, workspaceId: string, kind: AgentKind) =>
  Effect.map(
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
      kind,
    }),
    (started) => Option.getOrThrow(started).agent,
  );

/** Charles's workspace with Dean a member of it, a Manager Charles started there, and Mallory, outside it. */
const openManager = Effect.gen(function* () {
  const charles = yield* openAccount;
  const dean = yield* openAccount;
  const mallory = yield* openAccount;
  const workspace = yield* openWorkspace(charles);
  yield* joinWorkspace(workspace, dean);

  const manager = yield* openAgent(charles, workspace, AGENT_KIND.MANAGER);
  const target = { userId: charles, conversationId: manager.conversationId };

  return { charles, dean, mallory, workspace, manager, target };
});

it.layer(getTestDB())("who asked for an agent's turn", (it) => {
  it.effect("the member whose line opened the newest turn asks, not one who steered it after", () =>
    Effect.gen(function* () {
      const { charles, dean, mallory, target } = yield* openManager;
      yield* openRunningTurn(target, [{ member: charles }]);
      yield* openRunningTurn(target, [{ member: dean }, { member: charles }]);

      assert.equal(yield* turnAsker(target), dean);
      assert.equal(
        yield* turnAsker({ userId: mallory, conversationId: target.conversationId }),
        mallory,
        "another account reads no one's ask in the conversation",
      );
    }),
  );
});
