import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { CONVERSATION_PICTURE_BOUNDS } from "@repo/features/conversation-picture-wire";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { MAX_MEDIA_FILE_BYTES, WEBM_TYPE } from "@repo/features/video-signature";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { conversations } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB } from "../../testing/index.js";
import { readAttachmentBlobTombstones } from "../attachment-blob-tombstones.js";
import {
  keepConversationPicture,
  keepConversationPictures,
  type PictureToKeep,
  readConversationPicture,
} from "../conversation-pictures.js";
import type { ConversationTarget } from "../writer.js";

const IMAGE_BYTES = CONVERSATION_PICTURE_BOUNDS.MAX_IMAGE_BYTES;

function picture(
  mark: number,
  byteCount: number,
  contentType: PictureToKeep["contentType"] = INBOX_IMAGE_TYPE.PNG,
): PictureToKeep {
  const id = randomUUID();

  return {
    stored: { id, blobKey: `attachments/${id}`, byteCount },
    sha256: mark.toString(16).padStart(64, "0"),
    contentType,
    width: 1200,
    height: 720,
  };
}

const openConversation = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  const [row] = yield* db
    .insert(conversations)
    .values({ userId, kind: CONVERSATION_KIND.AGENT })
    .returning({ id: conversations.id });

  assert.ok(row);
  const target: ConversationTarget = { userId, conversationId: row.id };

  return target;
});

const OLD_BUDGET_BYTES = 200_000_000;

it.layer(getTestDB())("a transcript's pictures", (it) => {
  it.effect("past 200 MB, keeps a video of tens of MB and rolls no picture off", () =>
    Effect.gen(function* () {
      const target = yield* openConversation;

      const filled = yield* keepConversationPictures(
        target,
        Array.from({ length: OLD_BUDGET_BYTES / IMAGE_BYTES + 1 }, (_, index) =>
          picture(index, IMAGE_BYTES),
        ),
      );

      yield* TestClock.adjust("1 minute");

      const video = yield* keepConversationPicture(
        target,
        picture(9999, MAX_MEDIA_FILE_BYTES / 2, WEBM_TYPE),
      );

      assert.ok(Option.isSome(filled) && Option.isSome(video));

      const kept = yield* Effect.forEach([...filled.value, video.value], ({ id }) =>
        Effect.map(readConversationPicture(target.conversationId, id), Option.isSome),
      );

      assert.ok(kept.every(Boolean), "every picture the transcript kept is still kept");
      assert.deepEqual(yield* readAttachmentBlobTombstones(10), []);
    }),
  );

  it.effect("keeps a video up to the media file bound", () =>
    Effect.gen(function* () {
      const target = yield* openConversation;

      const kept = yield* keepConversationPicture(
        target,
        picture(30_000, MAX_MEDIA_FILE_BYTES, WEBM_TYPE),
      );

      assert.ok(Option.isSome(kept));
    }),
  );
});
