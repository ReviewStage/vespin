import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  DESCRIPTION_REVISION,
  type DescriptionWriter,
  listRevisions,
} from "@repo/database/models/description-revisions";
import { readTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, startTask } from "@repo/database/testing";
import type { DescriptionNote } from "@repo/features/description-notes";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { added } from "../testing/task-contents.js";
import {
  DESCRIPTION_SAVE_REFUSAL,
  DESCRIPTION_SAVE_STATUS,
  restoreRevision,
  saveNotes,
} from "./description-notes.js";

/**
 * A description's history, through the description's one write and the store's reads:
 * every save that changes the description is kept under its writer, the same
 * writer's saves in a row are one revision, a description from before history keeps
 * what it held as its first revision, and the description names its newest
 * revision's writer as its last edit. Synthetic accounts and tasks throughout.
 */

/** Notes that write a draft into a description, each in a section of its own. */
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

/** The developer, as the writer of an edit the window sends. */
const DEVELOPER: DescriptionWriter = { actor: DESCRIPTION_ACTOR.DEVELOPER };

const openTask = Effect.gen(function* () {
  const userId = yield* openUser;
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  return { userId, taskId: task.id, workspaceId: task.workspaceId };
});

/** The newest page of the description's history, which holds every revision a test here writes. */
const revisionsOf = (userId: string, taskId: string) =>
  Effect.map(listRevisions(userId, taskId), (page) => page.revisions);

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

  /**
   * The developer's notes, each a revision of its own: the saves stand further apart than
   * any join.
   */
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
    Effect.map(readTask(userId, taskId), (stored) => Option.getOrThrow(stored).text);

  it.effect("another account restores no revision of a plan it does not own", () =>
    Effect.gen(function* () {
      const { userId, taskId } = yield* openTask;
      const intruder = yield* openTask;
      yield* apart(userId, taskId, [
        ["Context", "Only admins can invite."],
        ["Goal", "Members invite by email."],
      ]);
      const before = yield* contentOf(userId, taskId);

      assert.deepEqual(yield* restoreRevision({ userId: intruder.userId, taskId }, 1), {
        status: DESCRIPTION_SAVE_STATUS.NOT_SAVED,
        reason: DESCRIPTION_SAVE_REFUSAL.NO_REVISION,
      });
      assert.deepEqual(yield* contentOf(userId, taskId), before);
      assert.equal((yield* revisionsOf(userId, taskId)).length, 2);
    }),
  );
});
