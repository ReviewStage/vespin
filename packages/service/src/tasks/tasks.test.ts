import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { DescriptionWriter } from "@repo/database/models/description-revisions";
import { listTasks, readTask, saveDescriptionText } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import {
  deleteTask,
  getTestDB,
  joinWorkspace,
  startTask,
  type TestTask,
  updateTask,
} from "@repo/database/testing";
import type { DescriptionNote } from "@repo/features/description-notes";
import { DESCRIPTION_ACTOR, type Description, TASK_STATUS } from "@repo/features/task-wire";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { added } from "../testing/task-contents.js";
import {
  DESCRIPTION_SAVE_REFUSAL,
  DESCRIPTION_SAVE_STATUS,
  type DescriptionBinding,
  type DescriptionSaveResult,
  saveNotes,
} from "./description-notes.js";
import {
  addTaskFollowerAsked,
  followerMachinesAsked,
  followTaskAsked,
  removeTaskFollowerAsked,
  setFollowerMachinesAsked,
  unfollowTaskAsked,
} from "./task-following.js";

const RELAY_TASK: TestTask = {
  name: "Teammate invitations",
};

const LEDGER_TASK: TestTask = {
  name: "Billing export",
};

const INVITATIONS_CONTEXT =
  "A workspace member cannot bring a teammate in without an admin creating the account.";

const INVITATIONS_HARD_PART = "- A withdrawn invite's link never grants access.";

const INVITATIONS_NOTES: readonly DescriptionNote[] = [
  added("Context", INVITATIONS_CONTEXT),
  added("Hard parts", INVITATIONS_HARD_PART),
  added("Open questions", "- Who can withdraw an invite?"),
  added("Assumptions", "- Invites reuse `memberships` with a `pending` state."),
];

const EMPTY_STATE_CONTEXT =
  "Developers opening the Plans tab for the first time see an empty list that says nothing about how to start.";

const EMPTY_STATE_NOTES: readonly DescriptionNote[] = [
  added("Context", EMPTY_STATE_CONTEXT),
  added("Goal", 'The empty list reads "No plans yet. Start one with New plan."'),
];

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const DEVELOPER: DescriptionWriter = { actor: DESCRIPTION_ACTOR.DEVELOPER };

function bound(userId: string, taskId: string): DescriptionBinding {
  return { userId, taskId };
}

function savedDocument(result: DescriptionSaveResult): Description {
  if (result.status !== DESCRIPTION_SAVE_STATUS.SAVED) {
    return assert.fail(`expected a save, got: ${JSON.stringify(result)}`);
  }

  return result.description;
}

const resumedDocument = (userId: string, taskId: string) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readTask(db, taskId)),
    (stored) =>
      Option.match(stored, {
        onNone: () => assert.fail("the plan did not read"),
        onSome: (found) => found.task.description,
      }),
  );

it.layer(getTestDB())("named plans and the notes that write them", (it) => {
  it.effect(
    "the list holds only the account's plans, newest started first, and reading or saving one moves none",
    () =>
      Effect.gen(function* () {
        const userId = yield* openUser;
        const other = yield* openUser;
        const relay = yield* startTask(userId, RELAY_TASK);
        yield* TestClock.adjust("1 minute");
        const ledger = yield* startTask(userId, LEDGER_TASK);
        yield* startTask(other, RELAY_TASK);
        yield* TestClock.adjust("1 minute");

        yield* readTask(yield* memberDb(userId), relay.id);
        yield* saveNotes(bound(userId, relay.id), INVITATIONS_NOTES, DEVELOPER);

        const listed = yield* listTasks(yield* memberDb(userId));
        assert.deepEqual(
          listed.map((summary) => summary.id),
          [ledger.id, relay.id],
        );
      }),
  );

  it.effect(
    "a member lists, opens, renames, saves notes and text on, and deletes a teammate's plan",
    () =>
      Effect.gen(function* () {
        const starter = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const started = yield* startTask(starter, RELAY_TASK);
        yield* joinWorkspace(started.workspaceId, teammate);

        assert.deepEqual(
          (yield* listTasks(yield* memberDb(teammate))).map((task) => task.id),
          [started.id],
        );
        assert.deepEqual(yield* resumedDocument(teammate, started.id), started.description);
        const renamed = yield* updateTask(teammate, started.id, { name: "Shared invitations" });
        assert.deepEqual(
          Option.map(renamed, (task) => task.name),
          Option.some("Shared invitations"),
        );

        const saved = savedDocument(
          yield* saveNotes(bound(teammate, started.id), INVITATIONS_NOTES, DEVELOPER),
        );

        assert.deepEqual(yield* resumedDocument(starter, started.id), saved);
        const edited = `${saved.body}\n## Rollout\n\nBehind a flag first.\n`;
        assert.equal(
          Option.isNone(yield* saveDescriptionText(yield* memberDb(stranger), started.id, edited)),
          true,
        );
        assert.equal(
          Option.isSome(yield* saveDescriptionText(yield* memberDb(teammate), started.id, edited)),
          true,
        );
        assert.equal((yield* resumedDocument(starter, started.id)).body, edited);

        assert.deepEqual(yield* listTasks(yield* memberDb(stranger)), []);
        assert.equal(Option.isNone(yield* readTask(yield* memberDb(stranger), started.id)), true);
        assert.equal(yield* deleteTask(stranger, started.id), false);

        assert.equal(yield* deleteTask(teammate, started.id), true);
        assert.equal(Option.isNone(yield* readTask(yield* memberDb(starter), started.id)), true);
      }),
  );

  it.effect("a second account cannot read, write, or delete another's plan", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const intruder = yield* openUser;
      const { id: taskId } = yield* startTask(owner, RELAY_TASK);
      yield* saveNotes(bound(owner, taskId), INVITATIONS_NOTES, DEVELOPER);
      const saved = yield* resumedDocument(owner, taskId);

      const result = yield* saveNotes(bound(intruder, taskId), EMPTY_STATE_NOTES, DEVELOPER);

      assert.deepEqual(result, {
        status: DESCRIPTION_SAVE_STATUS.NOT_SAVED,
        reason: DESCRIPTION_SAVE_REFUSAL.NO_TASK,
      });
      assert.equal(Option.isNone(yield* readTask(yield* memberDb(intruder), taskId)), true);
      assert.equal(yield* deleteTask(intruder, taskId), false);
      assert.deepEqual(yield* listTasks(yield* memberDb(intruder)), []);
      assert.deepEqual(yield* resumedDocument(owner, taskId), saved);
    }),
  );

  it.effect("a second account cannot rename another's plan", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const intruder = yield* openUser;
      const { id: taskId } = yield* startTask(owner, RELAY_TASK);
      const before = yield* readTask(yield* memberDb(owner), taskId);

      assert.equal(Option.isNone(yield* updateTask(intruder, taskId, { name: "Mine now" })), true);
      assert.equal(
        Option.isNone(yield* updateTask(owner, randomUUID(), { name: "Nothing" })),
        true,
      );
      assert.deepEqual(yield* readTask(yield* memberDb(owner), taskId), before);
    }),
  );

  it.effect("a second account cannot pin or settle another's plan", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const intruder = yield* openUser;
      const { id: taskId } = yield* startTask(owner, RELAY_TASK);
      const before = yield* readTask(yield* memberDb(owner), taskId);

      assert.equal(Option.isNone(yield* updateTask(intruder, taskId, { pinned: true })), true);
      assert.equal(
        Option.isNone(yield* updateTask(intruder, taskId, { status: TASK_STATUS.DONE })),
        true,
      );
      assert.deepEqual(yield* readTask(yield* memberDb(owner), taskId), before);
      assert.deepEqual(
        (yield* listTasks(yield* memberDb(owner))).map(({ id }) => id),
        [taskId],
      );
    }),
  );

  it.effect("a second account's follower reads and writes on another's plan are not found", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const intruder = yield* openUser;
      const { id: taskId } = yield* startTask(owner, RELAY_TASK);
      const db = yield* memberDb(intruder);

      const refused = yield* Effect.all([
        Effect.flip(followerMachinesAsked(db, taskId)),
        Effect.flip(followTaskAsked(db, taskId)),
        Effect.flip(unfollowTaskAsked(db, taskId)),
        Effect.flip(addTaskFollowerAsked(db, taskId, intruder)),
        Effect.flip(removeTaskFollowerAsked(db, taskId, owner)),
        Effect.flip(setFollowerMachinesAsked(db, taskId, true)),
      ]);

      for (const refusal of refused) assert.deepEqual(refusal, HOSTED_REFUSAL.NOT_FOUND);
      assert.deepEqual(yield* followerMachinesAsked(yield* memberDb(owner), taskId), {
        machines: [],
      });
    }),
  );
});
