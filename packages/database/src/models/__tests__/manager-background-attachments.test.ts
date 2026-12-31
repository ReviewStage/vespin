import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { eq, inArray } from "drizzle-orm";
import { DateTime, Effect, Exit } from "effect";
import { Database } from "../../core/query.js";
import { attachment } from "../../schemas/attachment.js";
import { attachmentBlobTombstone } from "../../schemas/attachment-blob-tombstone.js";
import {
  getTestDB,
  openAccount,
  openManagerAgent,
  storedAttachmentOf,
} from "../../testing/index.js";
import { discardAgent } from "../agent-store.js";

const keepBackground = (
  manager: { readonly id: string; readonly organizationId: string },
  alsoOf: { readonly conversationId?: string } = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const { id, blobKey, byteCount } = storedAttachmentOf(1_000);
    yield* db.insert(attachment).values({
      ...alsoOf,
      id,
      organizationId: manager.organizationId,
      backgroundManagerId: manager.id,
      contentType: CONVERSATION_MEDIA_TYPE.WEBP,
      sha256: id,
      width: 2048,
      height: 1024,
      byteCount,
      blobKey,
      createdAt: yield* DateTime.nowAsDate,
    });

    return { id, blobKey };
  });

const queuedOf = (keys: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({ key: attachmentBlobTombstone.key })
      .from(attachmentBlobTombstone)
      .where(inArray(attachmentBlobTombstone.key, [...keys]));

    return rows.map((row) => row.key).sort();
  });

it.layer(getTestDB())("a manager's background files", (it) => {
  it.effect("deleting the manager queues its files for purge, and no other manager's", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner);
      const other = yield* openManagerAgent(owner);
      const dark = yield* keepBackground(manager);
      const light = yield* keepBackground(manager);
      const kept = yield* keepBackground(other);
      const keys = [dark.blobKey, light.blobKey, kept.blobKey];

      assert.deepEqual(yield* queuedOf(keys), []);
      assert.equal(yield* discardAgent(owner, manager.id), true);
      assert.deepEqual(yield* queuedOf(keys), [dark.blobKey, light.blobKey].sort());

      const standing = yield* db
        .select({ id: attachment.id })
        .from(attachment)
        .where(inArray(attachment.id, [dark.id, light.id, kept.id]));

      assert.deepEqual(standing, [{ id: kept.id }]);
    }),
  );

  it.effect("deleting one file queues it alone", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const manager = yield* openManagerAgent(yield* openAccount);
      const replaced = yield* keepBackground(manager);
      const current = yield* keepBackground(manager);
      yield* db.delete(attachment).where(eq(attachment.id, replaced.id));

      assert.deepEqual(yield* queuedOf([replaced.blobKey, current.blobKey]), [replaced.blobKey]);
    }),
  );

  it.effect("a file has one owner: a manager's background is never a conversation's too", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);

      const shared = yield* Effect.exit(
        keepBackground(manager, { conversationId: manager.conversationId }),
      );

      assert.equal(Exit.isFailure(shared), true);
    }),
  );
});
