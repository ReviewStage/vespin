import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { RECORDING_MARK_KIND, type RecordingMarkInput } from "@repo/features/recording-wire";
import { Redis as UpstashRedis } from "@upstash/redis";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { Redis, redisOver } from "../../core/redis.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { conversations } from "../../schemas/storage.js";
import {
  deleteTask,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openPrivateManager,
  openWorkspace,
} from "../../testing/index.js";
import { deletePersonalAgents } from "../account-leaving.js";
import {
  appendRecordingMark,
  startRecordingSession,
  takeRecordingSessionMarks,
} from "../agent-recording-sessions.js";
import { deleteAgent, discardAgent } from "../agent-store.js";
import { deleteConversations } from "../conversation-delete.js";
import { transactionArmingDueChecks } from "../due-checks.js";

const STARTED = new Date("2026-12-31T12:00:00Z");

const MARK: RecordingMarkInput = {
  kind: RECORDING_MARK_KIND.STEP,
  text: "Click save",
  note: "Toast shown",
};

const KEPT_MARKS = [{ ...MARK, timeMs: 0 }];

const recording = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId, taskId: agentTable.taskId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    assert.ok(agent !== undefined);
    yield* startRecordingSession(agent.conversationId, "mac-1", STARTED);
    yield* appendRecordingMark(agent.conversationId, MARK, STARTED);

    return { agentId, ...agent };
  });

const openRecordingAgent = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

  return { userId, ...(yield* recording(agentId)) };
});

type RecordingAgent = Effect.Success<typeof openRecordingAgent>;

const conversationStands = (conversationId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.id, conversationId)),
    ),
    (rows) => rows.length === 1,
  );

const unreachableRedis = redisOver(
  new UpstashRedis({ request: () => Promise.reject(new Error("unreachable")) }),
);

it.layer(getTestDB())("deleting a conversation", (it) => {
  it.effect.each([
    {
      by: "itself",
      remove: ({ conversationId }: RecordingAgent) => deleteConversations([conversationId]),
    },
    {
      by: "its agent",
      remove: ({ userId, agentId }: RecordingAgent) =>
        Effect.flatMap(memberDb(userId), (db) =>
          deleteAgent(db, agentId, {
            standsStopped: () => Effect.succeed(true),
            beforeDelete: () => Effect.void,
          }),
        ),
    },
    {
      by: "its agent that never started",
      remove: ({ userId, agentId }: RecordingAgent) => discardAgent(userId, agentId),
    },
    {
      by: "its task",
      remove: ({ userId, taskId }: RecordingAgent) => deleteTask(userId, taskId ?? ""),
    },
  ])("by $by takes its recording's marks, and no other conversation's", ({ remove }) =>
    Effect.gen(function* () {
      const deleted = yield* openRecordingAgent;
      const other = yield* openRecordingAgent;
      yield* remove(deleted);

      assert.equal(yield* conversationStands(deleted.conversationId), false);
      assert.deepEqual(yield* takeRecordingSessionMarks(deleted.conversationId), []);
      assert.deepEqual(yield* takeRecordingSessionMarks(other.conversationId), KEPT_MARKS);
    }),
  );

  it.effect("by its account leaving takes its recording's marks", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const manager = yield* openPrivateManager(userId, yield* openWorkspace(userId));
      const { conversationId } = yield* recording(manager.id);
      yield* deletePersonalAgents(yield* memberDb(userId));

      assert.equal(yield* conversationStands(conversationId), false);
      assert.deepEqual(yield* takeRecordingSessionMarks(conversationId), []);
    }),
  );

  it.effect("keeps its recording's marks until the deletion commits", () =>
    Effect.gen(function* () {
      const { conversationId } = yield* openRecordingAgent;

      yield* Effect.flip(
        transactionArmingDueChecks(
          Effect.andThen(deleteConversations([conversationId]), Effect.fail("refused")),
        ),
      );

      assert.equal(yield* conversationStands(conversationId), true);
      assert.deepEqual(yield* takeRecordingSessionMarks(conversationId), KEPT_MARKS);
    }),
  );

  it.effect("stands when Redis cannot be reached", () =>
    Effect.gen(function* () {
      const { userId, agentId, conversationId } = yield* openRecordingAgent;

      const deleted = yield* discardAgent(userId, agentId).pipe(
        Effect.provideService(Redis, unreachableRedis),
      );

      assert.equal(deleted, true);
      assert.equal(yield* conversationStands(conversationId), false);
    }),
  );
});
