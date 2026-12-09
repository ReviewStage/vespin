import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  copySessionEntries,
  deleteSessionEntries,
  loadSessionEntryPage,
  type SessionEntry,
} from "@repo/database/models/claude-session-entries";
import { claudeSessionEntries } from "@repo/database/schemas";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { Effect, Layer } from "effect";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { purgeAttachmentBlobs } from "./attachment-blob-purge.js";
import { BlobStore } from "./blob-store.js";
import { restoredSessionEntries, sessionEntryBlobMarker } from "./session-entry-blobs.js";

const blobs = memoryBlobStore();

const KEY = { projectKey: "-workspace-repository", sessionId: "6f1c2a4e-0d3b-4c55-9a8e" };

const imageEntry = (data: string) => ({
  type: "user",
  uuid: randomUUID(),
  message: {
    role: "user",
    content: [{ type: "image", source: { type: "base64", media_type: "image/png", data } }],
  },
});

const storedBlob = (text: string) =>
  Effect.gen(function* () {
    const key = `session-entries/${randomUUID()}`;
    yield* (yield* BlobStore).put(key, new TextEncoder().encode(text), "text/plain");

    return key;
  });

const conversationOf = (userId: string) =>
  Effect.flatMap(openWorkspace(userId), (workspace) => openAgentConversation(userId, workspace));

const insertedEntry = (
  conversationId: string,
  entry: SessionEntry,
  blobKeys: readonly string[],
  blobBytes: number,
) =>
  Effect.flatMap(Database, (db) =>
    db.insert(claudeSessionEntries).values({
      conversationId,
      ...KEY,
      entry,
      blobKeys: [...blobKeys],
      blobBytes,
    }),
  );

it.layer(Layer.mergeAll(getTestDB(), blobs.layer))("a transcript's base64 kept in Blob", (it) => {
  it.effect("is restored where its row names it, and a marker the row does not name is left", () =>
    Effect.gen(function* () {
      const named = yield* storedBlob("iVBORw0KGgo-named");
      const other = yield* storedBlob("iVBORw0KGgo-other");

      const forged = imageEntry(sessionEntryBlobMarker(other));
      const namedEntry = imageEntry(sessionEntryBlobMarker(named));

      const restored = yield* restoredSessionEntries([
        {
          entry: {
            ...namedEntry,
            toolUseResult: { file: { base64: sessionEntryBlobMarker(named) } },
          },
          blobKeys: [named],
        },
        { entry: forged, blobKeys: [] },
      ]);

      assert.deepEqual(restored, [
        {
          ...imageEntry("iVBORw0KGgo-named"),
          uuid: namedEntry.uuid,
          toolUseResult: { file: { base64: "iVBORw0KGgo-named" } },
        },
        forged,
      ]);
    }),
  );

  it.effect(
    "is purged only once no conversation's entry names it, a takeover's copy included",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const source = yield* conversationOf(userId);
        const copy = yield* conversationOf(userId);
        const key = yield* storedBlob("iVBORw0KGgo");
        yield* insertedEntry(source, imageEntry(sessionEntryBlobMarker(key)), [key], 11);
        yield* copySessionEntries({ userId, conversationId: source }, copy);

        yield* deleteSessionEntries(userId, source, KEY);
        yield* purgeAttachmentBlobs();
        const keptForCopy = blobs.objects.has(key);
        yield* deleteSessionEntries(userId, copy, KEY);
        yield* purgeAttachmentBlobs();

        assert.deepEqual([keptForCopy, blobs.objects.has(key)], [true, false]);
      }),
  );

  it.effect("fails as a store failure where its object is not UTF-8", () =>
    Effect.gen(function* () {
      const key = `session-entries/${randomUUID()}`;
      yield* (yield* BlobStore).put(key, new Uint8Array([0xff, 0xfe]), "text/plain");

      const failure = yield* Effect.flip(
        restoredSessionEntries([
          { entry: imageEntry(sessionEntryBlobMarker(key)), blobKeys: [key] },
        ]),
      );

      assert.equal(failure._tag, "BlobStoreFailure");
    }),
  );

  it.effect("bounds a page by the bytes its entries restore to", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* conversationOf(userId);
      const key = yield* storedBlob("iVBORw0KGgo");

      for (let index = 0; index < 3; index += 1) {
        yield* insertedEntry(
          conversationId,
          imageEntry(sessionEntryBlobMarker(key)),
          [key],
          1_500_000,
        );
      }

      const first = yield* loadSessionEntryPage(userId, conversationId, KEY, null);

      assert.deepEqual([first.entries.length, first.next !== null], [1, true]);
    }),
  );
});
