import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { listMemories, MEMORY_OUTCOME } from "@repo/database/models/memory-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { Effect } from "effect";
import { ACTION_RESULT_STATUS } from "../core.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_MEMORY_SEARCH_VIA,
} from "../events/server-events.js";
import { type MemoryCall, NEW_MEMORY, runRecall, runRemember } from "./memory-tools.js";

const ANALYTICS = recordingProductAnalytics();

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const openCall = Effect.gen(function* () {
  const userId = yield* openAccount;

  const call: MemoryCall = {
    workspaceId: yield* openWorkspace(userId),
    userId,
  };

  return call;
});

it.layer(getTestDB())("the coding agent's memory tools", (it) => {
  it.effect("words that look like a credential are never kept, and the fact without it is", () =>
    Effect.gen(function* () {
      const call = yield* openCall;

      const credentials = [
        `The staging key is ${["sk", "proj", "AbCdEfGh1234567890IjKlMnOp"].join("-")}.`,
        `CI pushes with ${["ghp", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].join("_")}.`,
        "The database is postgres://deploy:hunter2hunter2@db.internal:5432/app.",
        "Staging password: correct-horse-battery",
        "The webhook secret is Zx81kQp0Lm3NvB7tR2yWc5dF9gH4jK6s.",
        `${"-".repeat(5)}BEGIN RSA PRIVATE KEY${"-".repeat(5)} MIIEow`,
      ];

      for (const text of credentials) {
        const answer = yield* runRemember(call, { text, replaces: NEW_MEMORY.NEW });
        assert.equal(answer.status, ACTION_RESULT_STATUS.REJECTED, text);
      }

      const fact =
        "Staging credentials live in the team's 1Password vault, commit 3f2a9c1e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a39.";

      for (const unanswered of [{ text: fact }, { text: fact, replaces: randomUUID() }]) {
        const answer = yield* runRemember(call, unanswered);
        assert.equal(answer.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(unanswered));
      }

      const saved = yield* runRemember(call, { text: fact, replaces: NEW_MEMORY.NEW });
      assert.equal(saved.outcome, MEMORY_OUTCOME.KEPT);

      assert.deepEqual(
        (yield* listMemories(yield* memberDb(call.userId), call.workspaceId)).map(
          (kept) => kept.text,
        ),
        [fact],
      );
    }),
  );

  it.effect("each search_memory call is counted with its results and agent, never its words", () =>
    Effect.gen(function* () {
      const opened = yield* openCall;
      const agentId = yield* openAgentOnOwnTask(opened.userId, opened.workspaceId);
      const call: MemoryCall = { ...opened, source: { agentId, messageId: null } };
      const fact = "Deploys go out through the merge queue on green.";
      yield* runRemember(call, { text: fact, replaces: NEW_MEMORY.NEW });

      const missed = yield* runRecall(call, { query: "pgvector embeddings" });
      const found = yield* runRecall(call, { query: "merge queue" });

      expect([missed.status, found.status]).toEqual([
        ACTION_RESULT_STATUS.ACCEPTED,
        ACTION_RESULT_STATUS.ACCEPTED,
      ]);

      expect(
        ANALYTICS.recorded
          .filter((event) => event.workspaceId === call.workspaceId)
          .filter((event) => event.name === SERVER_EVENT.MEMORY_SEARCH)
          .map((event) => event.properties),
      ).toEqual([
        { via: SERVER_MEMORY_SEARCH_VIA.TOOL, results: 0, agent_id: agentId },
        { via: SERVER_MEMORY_SEARCH_VIA.TOOL, results: 1, agent_id: agentId },
      ]);
    }).pipe(Effect.provide(ANALYTICS.layer)),
  );
});
