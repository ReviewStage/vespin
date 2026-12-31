import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  appendSessionEntries,
  copySessionEntries,
  deleteSessionEntries,
  holdsSession,
  loadSessionEntryPage,
  pruneSessionEntries,
  type SessionEntry,
} from "@repo/database/models/claude-session-entries";
import { claudeSessionEntries } from "@repo/database/schemas";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { purgeAttachmentBlobs } from "./attachment-blob-purge.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "./blob-store.js";
import {
  restoredSessionEntries,
  sessionEntryBlobMarker,
  writtenSessionEntries,
} from "./session-entry-blobs.js";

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

const PNG_BASE64 = `iVBORw0KGgo${"A".repeat(12_000)}`;

const readEntry = (base64: string) => ({
  ...imageEntry(base64),
  toolUseResult: { type: "image", file: { base64, type: "image/png" } },
});

const appendedAndLoaded = (userId: string, conversationId: string, entry: SessionEntry) =>
  Effect.gen(function* () {
    yield* appendSessionEntries(userId, conversationId, KEY, yield* writtenSessionEntries([entry]));
    const page = yield* loadSessionEntryPage(userId, conversationId, KEY, null);

    const [row] = yield* Effect.flatMap(Database, (db) =>
      db
        .select({ entry: claudeSessionEntries.entry })
        .from(claudeSessionEntries)
        .where(eq(claudeSessionEntries.conversationId, conversationId)),
    );

    return {
      loaded: yield* restoredSessionEntries(page.entries),
      storedChars: JSON.stringify(row?.entry).length,
    };
  });

const refusingPuts = Effect.map(Effect.service(BlobStore), (store) => ({
  ...store,
  put: (pathname: string) =>
    Effect.fail(
      new BlobStoreFailure({
        operation: BLOB_STORE_OPERATION.PUT,
        reason: BLOB_STORE_FAILURE.REQUEST,
        pathnames: [pathname],
      }),
    ),
}));

const stallingPuts = Effect.map(Effect.service(BlobStore), (store) => ({
  ...store,
  put: () => Effect.never,
}));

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

  it.effect("is purged with its entry after 35 days, and the cut session is not resumed", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* conversationOf(userId);
      const now = new Date();

      const daysAgo = (days: number) =>
        new Date(now.getTime() - Duration.toMillis(Duration.days(days)));

      const key = yield* storedBlob("iVBORw0KGgo");
      const stored = { conversationId, projectKey: KEY.projectKey };
      const young = imageEntry("young");
      const db = yield* Database;
      yield* db.insert(claudeSessionEntries).values([
        {
          ...stored,
          sessionId: "cut",
          entry: imageEntry(sessionEntryBlobMarker(key)),
          opens: true,
          blobKeys: [key],
          blobBytes: 11,
          createdAt: daysAgo(36),
        },
        { ...stored, sessionId: "cut", entry: young, createdAt: daysAgo(34) },
        { ...stored, sessionId: "whole", entry: young, opens: true, createdAt: daysAgo(34) },
      ]);

      const pruned = yield* pruneSessionEntries(now);
      yield* purgeAttachmentBlobs();

      assert.deepEqual(
        {
          pruned,
          object: blobs.objects.has(key),
          cut: yield* holdsSession(userId, conversationId, "cut"),
          whole: yield* holdsSession(userId, conversationId, "whole"),
          again: yield* pruneSessionEntries(now),
        },
        { pruned: 1, object: false, cut: false, whole: true, again: 0 },
      );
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

  it.effect("appended, keeps an image in Blob once and loads it back as the runner wrote it", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* conversationOf(userId);
      const entry = readEntry(PNG_BASE64);
      const before = blobs.objects.size;

      const { loaded, storedChars } = yield* appendedAndLoaded(userId, conversationId, entry);

      assert.deepEqual(
        { loaded, small: storedChars < 2_000, objects: blobs.objects.size - before },
        { loaded: [entry], small: true, objects: 1 },
      );
    }),
  );

  it.effect("appended with a leading byte-order mark, loads back with it", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* conversationOf(userId);
      const entry = readEntry(`\uFEFF${PNG_BASE64}`);

      const { loaded } = yield* appendedAndLoaded(userId, conversationId, entry);

      assert.deepEqual(loaded, [entry]);
    }),
  );

  it.effect("appended while the store stalls, stays inline once the write deadline passes", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* conversationOf(userId);
      const entry = readEntry(PNG_BASE64);
      const stalling = yield* stallingPuts;

      const appending = yield* appendedAndLoaded(userId, conversationId, entry).pipe(
        Effect.provideService(BlobStore, stalling),
        Effect.forkChild,
      );

      yield* TestClock.adjust(Duration.seconds(21));
      const { loaded, storedChars } = yield* Fiber.join(appending);

      assert.deepEqual(
        { loaded, inline: storedChars > PNG_BASE64.length },
        { loaded: [entry], inline: true },
      );
    }),
  );

  it.effect("appended while the store refuses, stays inline and its held key is purged later", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* conversationOf(userId);
      const entry = readEntry(PNG_BASE64);
      yield* TestClock.setTime(Date.UTC(2026, 11, 8));
      const refusing = yield* refusingPuts;

      const { loaded, storedChars } = yield* appendedAndLoaded(userId, conversationId, entry).pipe(
        Effect.provideService(BlobStore, refusing),
      );

      yield* TestClock.adjust(Duration.minutes(31));
      const purged = yield* purgeAttachmentBlobs();

      assert.deepEqual(
        { loaded, inline: storedChars > PNG_BASE64.length, purged: purged > 0 },
        { loaded: [entry], inline: true, purged: true },
      );
    }),
  );
});
