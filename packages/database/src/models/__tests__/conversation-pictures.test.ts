import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "@effect/vitest";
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

const { MAX_BYTES, MAX_BYTES_PER_CONVERSATION } = CONVERSATION_PICTURE_BOUNDS;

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

it.layer(getTestDB())("a transcript's pictures past its 200 MB", (it) => {
  describe("a picture that would pass the cap", () => {
    it.effect("is kept, and the transcript's oldest picture rolls off and is purged", () =>
      Effect.gen(function* () {
        const target = yield* openConversation;
        const oldest = yield* keepConversationPicture(target, picture(0, MAX_BYTES));
        yield* TestClock.adjust("1 minute");

        const filled = yield* keepConversationPictures(
          target,
          Array.from({ length: MAX_BYTES_PER_CONVERSATION / MAX_BYTES - 1 }, (_, index) =>
            picture(index + 1, MAX_BYTES),
          ),
        );

        yield* TestClock.adjust("1 minute");
        const newest = yield* keepConversationPicture(target, picture(9999, 1000));

        assert.ok(Option.isSome(oldest) && Option.isSome(filled));
        assert.ok(Option.isSome(newest), "the new picture is kept");
        const [older] = filled.value;
        assert.ok(older);

        const read = (id: string) =>
          Effect.map(readConversationPicture(target.conversationId, id), Option.isSome);

        assert.deepEqual(
          {
            oldest: yield* read(oldest.value.id),
            older: yield* read(older.id),
            newest: yield* read(newest.value.id),
          },
          { oldest: false, older: true, newest: true },
        );

        const purging = (yield* readAttachmentBlobTombstones(10)).map(({ key }) => key);
        assert.deepEqual(purging, [`attachments/${oldest.value.id}`]);
      }),
    );

    it.effect("rolls off a picture kept again after the pictures kept since", () =>
      Effect.gen(function* () {
        const target = yield* openConversation;
        const first = picture(10_000, MAX_BYTES);
        const shownAgain = yield* keepConversationPicture(target, first);
        yield* TestClock.adjust("1 minute");

        const filled = yield* keepConversationPictures(
          target,
          Array.from({ length: MAX_BYTES_PER_CONVERSATION / MAX_BYTES - 1 }, (_, index) =>
            picture(10_001 + index, MAX_BYTES),
          ),
        );

        yield* TestClock.adjust("1 minute");
        assert.ok(Option.isSome(yield* keepConversationPicture(target, first)));
        yield* TestClock.adjust("1 minute");
        const newest = yield* keepConversationPicture(target, picture(20_000, 1000));

        assert.ok(Option.isSome(shownAgain) && Option.isSome(filled) && Option.isSome(newest));

        const read = yield* readConversationPicture(target.conversationId, shownAgain.value.id);
        assert.ok(Option.isSome(read), "the picture kept again is still kept");
      }),
    );
  });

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
