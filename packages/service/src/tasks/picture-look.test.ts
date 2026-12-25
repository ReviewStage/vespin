import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { DESCRIPTION_ATTACHMENT_KEEP } from "@repo/database/models/description-attachments";
import { user } from "@repo/database/schemas/auth";
import { createTask, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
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

const openPicturedTasks = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const outsider = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const task = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
  const other = yield* createTask(owner, { organizationId: workspace, name: "Billing" });
  const kept = yield* keepDescriptionFileBytes(yield* memberDb(teammate), task.id, PICTURE);

  if (kept.status !== DESCRIPTION_ATTACHMENT_KEEP.KEPT)
    return assert.fail("the picture was not kept");
  const address = descriptionAttachmentAddress({ taskId: task.id, attachmentId: kept.id }, "acme");

  return { owner, outsider, taskId: task.id, otherId: other.id, attachmentId: kept.id, address };
});

function lookCall(userId: string, taskId: string): DescriptionBinding {
  return { userId, taskId: taskId };
}

const noPdfWrite: PdfWrite = () => Effect.die(new Error("a PDF was written"));

const look = (call: DescriptionBinding, address: string) =>
  runLookAtPicture(call, unparsedWire({ address }), noPdfWrite);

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
