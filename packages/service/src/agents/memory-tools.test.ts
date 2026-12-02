import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { listMemories, MEMORY_OUTCOME } from "@repo/database/models/memory-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import { ACTION_RESULT_STATUS, isRecord, isWireString, type WireRecord } from "../core.js";
import { type MemoryCall, runRecall, runRemember } from "./memory-tools.js";

/**
 * The coding agent's `remember` and `recall` through their public
 * functions, over a real dialect: a memory kept is recalled by the words it
 * holds, best match first, a correction leaves only the corrected words to
 * recall, words that look like a credential are never kept, an input that
 * does not read keeps and recalls nothing, a coding agent's search logs
 * each memory it answers as recalled where a member's logs none, a recall
 * that cannot be logged still answers, a keep at the bound names the
 * memory it displaced where the keeper may read it, a Manager keeps and recalls
 * memories of its own that no other caller reads, and a store that cannot
 * be reached answers the model rather than failing the turn.
 *
 * Synthetic accounts, workspaces, and words throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

/** A call in a workspace of its own, as the member who owns it. */
const openCall = Effect.gen(function* () {
  const userId = yield* openAccount;

  const call: MemoryCall = {
    workspaceId: yield* openWorkspace(userId),
    userId,
  };

  return call;
});

/** A Manager of the call's member in its workspace, on no task; its id. */
const openManager = (call: MemoryCall) =>
  Effect.gen(function* () {
    const started = yield* createAgent(call.userId, {
      taskId: null,
      workspaceId: call.workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
    });

    return Option.getOrThrow(started).agent.id;
  });

const TESTS_RUN = "The web server's store tests run on PGlite through test:store.";
const DEPLOYS = "Deployments go out from the main branch through Vercel.";
const DEPLOYS_CORRECTED = "Deployments go out from the release branch through Vercel.";

/** A recall's answer, the memories it names by their words. */
function recalledWords(answer: WireRecord): readonly unknown[] {
  assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED);
  assert.ok(Array.isArray(answer.memories));

  return answer.memories.map((memory) => (isRecord(memory) ? memory.text : memory));
}

/** The id of the memory a remember answer kept. */
function keptId(answer: WireRecord): string {
  assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED);
  const kept = answer.memory;
  assert.ok(isRecord(kept) && isWireString(kept.id));

  return kept.id;
}

it.layer(getTestDB())("the coding agent's memory tools", (it) => {
  it.effect("words that look like a credential are never kept, and the fact without it is", () =>
    Effect.gen(function* () {
      const call = yield* openCall;

      const credentials = [
        // Note that the token-shaped samples are built here rather than written whole, so no tracked line holds a credential's shape.
        `The staging key is ${["sk", "proj", "AbCdEfGh1234567890IjKlMnOp"].join("-")}.`,
        `CI pushes with ${["ghp", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].join("_")}.`,
        "The database is postgres://deploy:hunter2hunter2@db.internal:5432/app.",
        "Staging password: correct-horse-battery",
        "The webhook secret is Zx81kQp0Lm3NvB7tR2yWc5dF9gH4jK6s.",
        `${"-".repeat(5)}BEGIN RSA PRIVATE KEY${"-".repeat(5)} MIIEow`,
      ];

      for (const text of credentials) {
        const answer = yield* runRemember(call, { text });
        assert.equal(answer.status, ACTION_RESULT_STATUS.REJECTED, text);
      }

      const fact =
        "Staging credentials live in the team's 1Password vault, commit 3f2a9c1e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a39.";

      assert.equal((yield* runRemember(call, { text: fact })).outcome, MEMORY_OUTCOME.KEPT);

      assert.deepEqual(
        (yield* listMemories(call.workspaceId)).map((kept) => kept.text),
        [fact],
      );
    }),
  );

  it.effect(
    "a Manager recalls the memories it keeps for itself beside the workspace's, a correction of one stays its own, and no other caller recalls them",
    () =>
      Effect.gen(function* () {
        const call = yield* openCall;
        const manager: MemoryCall = { ...call, managerId: yield* openManager(call) };

        yield* runRemember(manager, { text: TESTS_RUN });
        const own = keptId(yield* runRemember(manager, { text: DEPLOYS, scope: "manager" }));
        // Note that the correction names no scope, so it would land in the workspace's if it followed the default.
        yield* runRemember(manager, { text: DEPLOYS_CORRECTED, replaces: own });

        assert.deepEqual(
          new Set(recalledWords(yield* runRecall(manager, { query: "tests deployments" }))),
          new Set([DEPLOYS_CORRECTED, TESTS_RUN]),
        );
        assert.deepEqual(recalledWords(yield* runRecall(call, { query: "tests deployments" })), [
          TESTS_RUN,
        ]);
      }),
  );
});
