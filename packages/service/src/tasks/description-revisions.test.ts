import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  DESCRIPTION_REVISION,
  type DescriptionWriter,
} from "@repo/database/models/description-revisions";
import { readTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { descriptionRevision, task } from "@repo/database/schemas/task";
import { createTask, getTestDB, openTaskAgent, startTask } from "@repo/database/testing";
import type { DescriptionNote } from "@repo/features/description-notes";
import { DESCRIPTION_ACTOR, type TaskOrigin } from "@repo/features/task-wire";
import { and, eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { taskHistoryServed } from "../live/reads/task-history.js";
import { added } from "../testing/task-contents.js";
import {
  DESCRIPTION_SAVE_REFUSAL,
  DESCRIPTION_SAVE_STATUS,
  restoreRevision,
  saveNotes,
} from "./description-notes.js";

const DRAFT_NOTES: readonly DescriptionNote[] = [
  added("Context", "A member cannot bring a teammate in without an admin."),
  added("Hard parts", "- A withdrawn invite's link never grants access."),
  added("Open questions", "- Who can withdraw an invite?"),
];

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const DEVELOPER: DescriptionWriter = { actor: DESCRIPTION_ACTOR.DEVELOPER };

const openTask = Effect.gen(function* () {
  const userId = yield* openUser;
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  return { userId, taskId: task.id, workspaceId: task.workspaceId };
});

const revisionsOf = (userId: string, taskId: string) =>
  Effect.map(taskHistoryServed.read({ userId, input: { id: taskId } }), (page) => page.revisions);

it.layer(getTestDB())("a description's history", (it) => {
  it.effect("another account reads no history of a plan it does not own", () =>
    Effect.gen(function* () {
      const { userId, taskId } = yield* openTask;
      const intruder = yield* openTask;
      yield* saveNotes({ userId, taskId }, DRAFT_NOTES, DEVELOPER);

      assert.deepEqual(yield* revisionsOf(intruder.userId, taskId), []);
      assert.equal((yield* revisionsOf(userId, taskId)).length, 1);
    }),
  );

  const apart = (userId: string, taskId: string, notes: readonly (readonly [string, string])[]) =>
    Effect.forEach(
      notes,
      ([heading, text]) =>
        Effect.andThen(
          saveNotes({ userId, taskId }, [added(heading, text)], DEVELOPER),
          TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1)),
        ),
      { discard: true },
    );

  const contentOf = (userId: string, taskId: string) =>
    Effect.map(
      Effect.flatMap(memberDb(userId), (db) => readTask(db, taskId)),
      (stored) => Option.getOrThrow(stored).text,
    );

  it.effect("another account restores no revision of a plan it does not own", () =>
    Effect.gen(function* () {
      const { userId, taskId } = yield* openTask;
      const intruder = yield* openTask;
      yield* apart(userId, taskId, [
        ["Context", "Only admins can invite."],
        ["Goal", "Members invite by email."],
      ]);
      const before = yield* contentOf(userId, taskId);

      assert.deepEqual(yield* restoreRevision(yield* memberDb(intruder.userId), taskId, 1), {
        status: DESCRIPTION_SAVE_STATUS.NOT_SAVED,
        reason: DESCRIPTION_SAVE_REFUSAL.NO_REVISION,
      });
      assert.deepEqual(yield* contentOf(userId, taskId), before);
      assert.equal((yield* revisionsOf(userId, taskId)).length, 2);
    }),
  );

  const headOf = (taskId: string) =>
    Effect.gen(function* () {
      const db = yield* Database;

      const [head] = yield* db
        .select({
          text: task.description,
          journal: task.agentEdits,
          seq: descriptionRevision.seq,
          headText: descriptionRevision.description,
          headAgentId: descriptionRevision.agentId,
          headEdits: descriptionRevision.agentEdits,
        })
        .from(task)
        .leftJoin(
          descriptionRevision,
          and(eq(descriptionRevision.taskId, task.id), eq(descriptionRevision.seq, task.headSeq)),
        )
        .where(eq(task.id, taskId));

      return head ?? assert.fail("no task");
    });

  it.effect(
    "every save leaves the task pointing at a revision that holds its text, and an agent's edits on the revision they were merged into",
    () =>
      Effect.gen(function* () {
        const { userId, taskId, workspaceId } = yield* openTask;
        const agentId = yield* openTaskAgent(userId, workspaceId, taskId);
        const agent: DescriptionWriter = { actor: DESCRIPTION_ACTOR.AGENT, agentId };
        const binding = { userId, taskId };

        assert.equal((yield* headOf(taskId)).seq, null);

        yield* saveNotes(binding, [added("Context", "Only admins can invite.")], DEVELOPER);
        const first = yield* headOf(taskId);
        assert.equal(first.seq, 1);
        assert.equal(first.headText, first.text);
        assert.equal(first.headEdits, null);

        yield* saveNotes(binding, [added("Goal", "Members invite by email.")], agent);
        yield* TestClock.adjust(Duration.minutes(1));
        yield* saveNotes(binding, [added("Goal", "An invite expires.")], agent);
        const merged = yield* headOf(taskId);
        assert.equal(merged.seq, 2);
        assert.equal(merged.headText, merged.text);
        assert.equal(merged.headEdits?.length, 2);
        assert.deepEqual(merged.headEdits, merged.journal);

        yield* restoreRevision(yield* memberDb(userId), taskId, 1);
        const restored = yield* headOf(taskId);
        assert.equal(restored.seq, 3);
        assert.equal(restored.text, first.text);
        assert.equal(restored.headText, first.text);
        assert.equal(restored.headEdits, null);
      }),
  );

  it.effect("a task made with text starts at a first revision by whoever made it", () =>
    Effect.gen(function* () {
      const { userId, taskId, workspaceId } = yield* openTask;
      const agentId = yield* openTaskAgent(userId, workspaceId, taskId);
      const origin: TaskOrigin = { actor: DESCRIPTION_ACTOR.AGENT, agentId };
      const started = { organizationId: workspaceId, text: "## Goal\n\nInvite by email." };
      const byMember = yield* createTask(userId, started);
      const byAgent = yield* createTask(userId, { ...started, origin });

      const expected = { seq: 1, headText: started.text };
      const { seq, headText, headAgentId } = yield* headOf(byAgent.id);
      assert.deepEqual({ seq, headText, headAgentId }, { ...expected, headAgentId: agentId });
      const member = yield* headOf(byMember.id);
      assert.deepEqual(
        { seq: member.seq, headText: member.headText, headAgentId: member.headAgentId },
        { ...expected, headAgentId: null },
      );
    }),
  );
});
