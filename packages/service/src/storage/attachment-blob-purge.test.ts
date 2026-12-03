/**
 * attachment-blob-purge.test.ts -- a delete that reaches an attachment purges its stored object through the due check it arms, with no sweep.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { dueCheckListener } from "../due-checks/due-checks.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { BlobStore } from "./blob-store.js";

const blobs = memoryBlobStore();

const services = Layer.provideMerge(dueCheckListener, Layer.merge(getTestDB(), blobs.layer));

it.layer(services)("a deleted attachment's stored object", (it) => {
  it.effect("is purged once its conversation is deleted, with no sweep", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* openAgentConversation(userId, yield* openWorkspace(userId));
      const id = randomUUID();
      const blobKey = `attachments/${id}`;
      yield* (yield* BlobStore).put(blobKey, new Uint8Array([1, 2, 3]), INBOX_IMAGE_TYPE.PNG);

      const kept = yield* keepConversationPicture(
        { userId, conversationId },
        {
          stored: { id, blobKey, byteCount: 3 },
          sha256: "a".repeat(64),
          contentType: INBOX_IMAGE_TYPE.PNG,
          width: 1,
          height: 1,
        },
      );

      assert.ok(Option.isSome(kept));

      yield* deleteConversations([conversationId]);
      yield* TestClock.adjust(Duration.seconds(10));

      assert.equal(blobs.objects.has(blobKey), false);
    }),
  );
});
