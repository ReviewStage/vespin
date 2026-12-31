import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openChiefOfStaff, startTask } from "@repo/database/testing";
import { revisionsOf, TASK_HISTORY_READ } from "@repo/features/task-history-live";
import {
  DESCRIPTION_ACTOR,
  DESCRIPTION_HISTORY_BOUNDS,
  UNKNOWN_AGENT_LABEL,
} from "@repo/features/task-wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { restoreRevision, saveNotes } from "../../tasks/description-notes.js";
import { added } from "../../testing/task-contents.js";
import { taskHistoryRead, taskHistoryServed } from "./task-history.js";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const liveHistoryOf = (reader: string, taskId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      taskHistoryRead.statements({ userId: reader, id: taskId }),
    );

    const rows = yield* Schema.decodeUnknownEffect(TASK_HISTORY_READ.rows)({
      revisions: yield* runLive(statements.revisions),
    });

    return revisionsOf(rows);
  });

it.layer(getTestDB())("a task's history followed live", (it) => {
  it.effect(
    "answers its first load and its live rows alike as saves land, pages back, and answers nothing to a stranger",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        const binding = { userId: owner, taskId: task.id };

        const held = (userId: string, before?: number) =>
          taskHistoryServed.read({
            userId,
            input: { id: task.id, ...(before === undefined ? undefined : { before }) },
          });

        const agrees = Effect.gen(function* () {
          const first = yield* held(owner);
          assert.deepEqual(yield* liveHistoryOf(owner, task.id), first);

          return first;
        });

        const later = TestClock.adjust(Duration.hours(1));

        assert.deepEqual(yield* agrees, { revisions: [] });

        const db = yield* Database;
        yield* saveNotes(binding, [added("Context", "A member cannot bring a teammate in.")], {
          actor: DESCRIPTION_ACTOR.DEVELOPER,
        });

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Teammate invitations",
          prompt: null,
          repository: "acme/relay",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        yield* later;
        yield* saveNotes(binding, [added("Open questions", "- Who may withdraw an invite?")], {
          actor: DESCRIPTION_ACTOR.AGENT,
          agentId: Option.getOrThrow(started).agent.id,
        });
        yield* later;
        yield* saveNotes(binding, [added("Hard parts", "- Links expire.")], {
          actor: DESCRIPTION_ACTOR.DEVELOPER,
        });
        yield* later;
        yield* restoreRevision(yield* memberDb(owner), task.id, 1);
        const written = yield* agrees;
        assert.equal(written.revisions.length, 4);
        assert.ok(written.revisions.some((line) => line.restoredFrom !== undefined));

        yield* db.insert(descriptionRevision).values(
          Array.from({ length: DESCRIPTION_HISTORY_BOUNDS.PAGE }, (_, index) => ({
            taskId: task.id,
            seq: 5 + index,
            actor: DESCRIPTION_ACTOR.DEVELOPER,
            userId: owner,
            description: `# Teammate invitations\n\nSave ${index}.`,
            changes: 1,
            startedAt: new Date(10_000_000 + index),
            createdAt: new Date(10_000_000 + index),
          })),
        );
        const paged = yield* agrees;
        assert.equal(paged.revisions.length, DESCRIPTION_HISTORY_BOUNDS.PAGE);
        assert.notEqual(paged.earlier, undefined);

        const older = yield* held(owner, paged.earlier);
        assert.deepEqual(
          [...paged.revisions, ...older.revisions].map(({ seq }) => seq),
          Array.from({ length: DESCRIPTION_HISTORY_BOUNDS.PAGE + 4 }, (_, index) => 54 - index),
        );
        assert.equal(older.earlier, undefined);

        assert.deepEqual(yield* liveHistoryOf(stranger, task.id), { revisions: [] });
        assert.deepEqual(yield* held(stranger), { revisions: [] });
        assert.deepEqual(yield* held(stranger, paged.earlier), { revisions: [] });
      }),
  );

  it.effect("names a revision's agent only to a member who can open that agent", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const teammate = yield* openUser;
      const task = yield* startTask(owner, { name: "Teammate invitations" });
      yield* joinWorkspace(task.workspaceId, teammate);
      const { id: agentId } = yield* openChiefOfStaff(owner, task.workspaceId);
      yield* Database.use((db) =>
        db.update(agentTable).set({ title: "Runway plan" }).where(eq(agentTable.id, agentId)),
      );
      yield* saveNotes({ userId: owner, taskId: task.id }, [added("Context", "Links expire.")], {
        actor: DESCRIPTION_ACTOR.AGENT,
        agentId,
      });

      const labelsOf = (userId: string) =>
        Effect.gen(function* () {
          const held = yield* taskHistoryServed.read({ userId, input: { id: task.id } });
          assert.deepEqual(yield* liveHistoryOf(userId, task.id), held);

          return held.revisions.flatMap(({ lastEdit: { label } }) =>
            label === undefined ? [] : [label],
          );
        });

      assert.deepEqual(yield* labelsOf(owner), ["Runway plan"]);
      assert.deepEqual(yield* labelsOf(teammate), [UNKNOWN_AGENT_LABEL]);
    }),
  );
});
