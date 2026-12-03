import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { DESCRIPTION_ATTACHMENT_KEEP } from "@repo/database/models/description-attachments";
import { createTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { descriptionAttachmentAddress } from "@repo/features/description-attachment-link";
import { PICTURE_TYPE, type Picture } from "@repo/features/picture-wire";
import { unparsedWire } from "@repo/wire";
import { Effect, Layer } from "effect";
import { keepDescriptionFileBytes } from "../storage/attachment-keeps.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import type { DescriptionBinding } from "./description-notes.js";
import {
  type PdfWrite,
  PICTURE_LOOK_REFUSAL,
  pictureNotLooked,
  runLookAtPicture,
} from "./picture-look.js";

/**
 * `look_at_picture`, the planning model's and a coding agent's look at one
 * of the description's pictures, through its public functions against a real
 * dialect: a member's look hands the model the picture as an image while
 * the conversation keeps only that it looked; a picture of another description, one
 * the description does not hold, and one read by an account outside the plan's
 * workspace are refused alike; a video is refused, and its bytes reach no
 * model in any form; and a turn looks as often as it asks. The
 * model is the boundary, played by reading what it would be shown.
 *
 * Synthetic accounts and pictures throughout.
 */

/** A picture's bytes: a PNG's signature and a few more, which is all the store reads of them. */
const PICTURE: Picture = {
  contentType: PICTURE_TYPE.PNG,
  bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]),
};

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** Two plans in a workspace the owner made and the teammate joined, a picture the teammate pasted into the first, and an account in neither. */
const openPicturedTasks = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const outsider = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const task = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
  const other = yield* createTask(owner, { organizationId: workspace, name: "Billing" });
  const kept = yield* keepDescriptionFileBytes(teammate, task.id, PICTURE);

  if (kept.status !== DESCRIPTION_ATTACHMENT_KEEP.KEPT)
    return assert.fail("the picture was not kept");
  const address = descriptionAttachmentAddress({ taskId: task.id, attachmentId: kept.id }, "acme");

  return { owner, outsider, taskId: task.id, otherId: other.id, attachmentId: kept.id, address };
});

/** A look as a turn makes one: bound to the description as the account. */
function lookCall(userId: string, taskId: string): DescriptionBinding {
  return { userId, taskId: taskId };
}

/** A writer for a look that names no PDF, which writes nothing. */
const noPdfWrite: PdfWrite = () => Effect.die(new Error("a PDF was written"));

const look = (call: DescriptionBinding, address: string) =>
  runLookAtPicture(call, unparsedWire({ address }), noPdfWrite);

/** The Blob store every attachment the suite keeps stands in. */
const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("look_at_picture", (it) => {
  it.effect(
    "a picture of another description, one the description does not hold, an outsider's look, and an address that is no picture's are refused, in words the model reads and keeps",
    () =>
      Effect.gen(function* () {
        const { owner, outsider, taskId, otherId, attachmentId, address } =
          yield* openPicturedTasks;

        const missing = descriptionAttachmentAddress(
          { taskId: taskId, attachmentId: randomUUID() },
          "acme",
        );

        const pageOfTask = address.slice(0, address.indexOf("/files/"));

        const answers = [
          yield* look(lookCall(owner, otherId), address),
          yield* look(lookCall(owner, taskId), missing),
          yield* look(lookCall(outsider, taskId), address),
          yield* look(lookCall(owner, taskId), pageOfTask),
          yield* runLookAtPicture(
            lookCall(owner, taskId),
            unparsedWire({ attachmentId }),
            noPdfWrite,
          ),
        ];

        assert.deepEqual(answers, [
          pictureNotLooked(PICTURE_LOOK_REFUSAL.ELSEWHERE),
          pictureNotLooked(PICTURE_LOOK_REFUSAL.NO_PICTURE),
          pictureNotLooked(PICTURE_LOOK_REFUSAL.NO_PICTURE),
          pictureNotLooked(PICTURE_LOOK_REFUSAL.ELSEWHERE),
          pictureNotLooked(PICTURE_LOOK_REFUSAL.UNREADABLE),
        ]);
      }),
  );
});
