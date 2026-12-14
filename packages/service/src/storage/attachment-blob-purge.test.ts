import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { holdSessionBlobKeys } from "@repo/database/models/claude-session-entries";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { dueCheckListener, republishOverdueDueChecks } from "../due-checks/due-checks.js";
import { lateCatches } from "../maintenance/late-catch.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { purgeAttachmentBlobs } from "./attachment-blob-purge.js";
import { BlobStore } from "./blob-store.js";

const blobs = memoryBlobStore();

const services = Layer.provideMerge(
  dueCheckListener,
  Layer.mergeAll(getTestDB(), blobs.layer, noNetwork, memorySandbox().layer),
);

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

  it.effect("is purged on the reconcile's catch-up when its transcript never named it", () =>
    Effect.gen(function* () {
      const now = Date.parse("2026-01-01T00:00:00Z");
      yield* TestClock.setTime(now);
      const blobKey = `session-blobs/${randomUUID()}`;
      yield* (yield* BlobStore).put(blobKey, new Uint8Array([1]), INBOX_IMAGE_TYPE.PNG);
      yield* holdSessionBlobKeys([blobKey], new Date(now));

      yield* TestClock.adjust(Duration.minutes(33));
      yield* republishOverdueDueChecks(
        yield* Clock.currentTimeMillis,
        Duration.toMillis(Duration.minutes(2)),
        10,
      );
      yield* TestClock.adjust(Duration.seconds(10));

      assert.equal(blobs.objects.has(blobKey), false);
    }),
  );

  it.effect("counts as late only a tombstone purged past grace after it fell due", () =>
    Effect.gen(function* () {
      const now = Date.parse("2026-01-01T00:00:00Z");
      const dueAt = (secondsAgo: number) => new Date(now - secondsAgo * 1000);
      yield* TestClock.setTime(now);
      yield* (yield* Database).insert(attachmentBlobTombstone).values([
        { key: `attachments/${randomUUID()}`, createdAt: dueAt(1) },
        { key: `attachments/${randomUUID()}`, createdAt: dueAt(60) },
      ]);
      const late = lateCatches();

      yield* purgeAttachmentBlobs(late);

      assert.equal(late.count(), 1);
    }),
  );
});
