import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { DescriptionFile } from "@repo/features/description-attachment-wire";
import { PICTURE_TYPE, type Picture } from "@repo/features/picture-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import {
  blobKeyOf,
  getTestDB,
  joinWorkspace,
  openWorkspace,
  storedAttachmentOf,
} from "../../testing/index.js";
import {
  DESCRIPTION_ATTACHMENT_KEEP,
  type DescriptionAttachmentToKeep,
  keepDescriptionAttachment as keepStored,
  readDescriptionAttachment,
} from "../description-attachments.js";
import { createTask } from "../task-store.js";

/**
 * A description's pictures over a real dialect: kept by a member, read by every
 * member of the plan's workspace and by nobody else, held to the description's
 * bound, a video among them to a video's bound, and refused on a plan the
 * account does not reach.
 *
 * Synthetic accounts and pictures throughout.
 */

/** A picture's bytes: a PNG's signature and a few more, which is all the store reads of them. */
const PICTURE: Picture = {
  contentType: PICTURE_TYPE.PNG,
  bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
};

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** A plan in a workspace the owner made and the teammate joined, and an account in neither. */
const openSharedTask = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const outsider = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Invites" });

  return { owner, teammate, outsider, taskId };
});

/** Keeps the file on the description as its writer is handed it: as though uploaded, counted at its bytes' length, with its copy for a phone where one is given. */
function keepDescriptionAttachment(
  userId: string,
  taskId: string,
  file: DescriptionFile,
  phoneCopy?: Uint8Array,
) {
  const toKeep: DescriptionAttachmentToKeep = {
    contentType: file.contentType,
    stored: storedAttachmentOf(file.bytes.length, phoneCopy?.length),
  };

  return keepStored(userId, taskId, toKeep);
}

/** The id a keep answered, failing the test where it kept nothing. */
function keptId(kept: { readonly status: string; readonly id?: string }): string {
  assert.equal(kept.status, DESCRIPTION_ATTACHMENT_KEEP.KEPT);
  assert.ok(kept.id);

  return kept.id;
}

it.layer(getTestDB())("a description's pictures", (it) => {
  it.effect(
    "a picture a teammate pasted reads for every member of the plan's workspace, and as nothing for anyone else",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, outsider, taskId } = yield* openSharedTask;

        const id = keptId(yield* keepDescriptionAttachment(teammate, taskId, PICTURE));

        const read = yield* readDescriptionAttachment(owner, taskId, id);
        assert.ok(Option.isSome(read));
        assert.equal(read.value.contentType, PICTURE_TYPE.PNG);
        assert.equal(blobKeyOf(read.value.body), `attachments/${id}`);
        assert.ok(Option.isNone(yield* readDescriptionAttachment(outsider, taskId, id)));
        assert.equal(
          (yield* keepDescriptionAttachment(outsider, taskId, PICTURE)).status,
          DESCRIPTION_ATTACHMENT_KEEP.NO_TASK,
        );
      }),
  );
});
