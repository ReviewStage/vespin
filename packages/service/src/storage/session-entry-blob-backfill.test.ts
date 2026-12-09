import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  loadSessionEntryPage,
  type SessionEntry,
} from "@repo/database/models/claude-session-entries";
import { claudeSessionBlobBackfill, claudeSessionEntries } from "@repo/database/schemas";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { BlobStore } from "./blob-store.js";
import { moveSessionEntriesToBlob } from "./session-entry-blob-backfill.js";
import { restoredSessionEntries } from "./session-entry-blobs.js";

const blobs = memoryBlobStore();

const KEY = { projectKey: "-workspace-repository", sessionId: "6f1c2a4e-0d3b-4c55-9a8e" };

const PNG_BASE64 = randomBytes(9_000).toString("base64");

const toolResult = (data: string): SessionEntry => ({
  type: "user",
  uuid: randomUUID(),
  message: {
    role: "user",
    content: [
      {
        type: "tool_result",
        tool_use_id: "toolu_1",
        content: [{ type: "image", source: { type: "base64", media_type: "image/png", data } }],
      },
    ],
  },
  toolUseResult: { type: "image", file: { base64: data, type: "image/png" } },
});

const plain: SessionEntry = {
  type: "assistant",
  uuid: randomUUID(),
  message: { role: "assistant", content: `words about base64 ${"w".repeat(12_000)}` },
};

const restartedBackfill = Effect.flatMap(Database, (db) =>
  db
    .update(claudeSessionBlobBackfill)
    .set({ after: 0, pass: 1, passed: [], leasedUntil: null })
    .where(eq(claudeSessionBlobBackfill.id, 1)),
);

it.layer(Layer.mergeAll(getTestDB(), blobs.layer))("the session entry backfill", (it) => {
  it.effect("moves an entry kept inline into Blob, and the runner reads it back as written", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const conversationId = yield* openAgentConversation(userId, yield* openWorkspace(userId));
      const image = toolResult(PNG_BASE64);
      const db = yield* Database;
      yield* db
        .insert(claudeSessionEntries)
        .values([image, plain].map((entry) => ({ conversationId, ...KEY, entry })));

      const moved = yield* moveSessionEntriesToBlob();
      const page = yield* loadSessionEntryPage(userId, conversationId, KEY, null);

      const stored = yield* db
        .select({ blobKeys: claudeSessionEntries.blobKeys })
        .from(claudeSessionEntries)
        .where(eq(claudeSessionEntries.conversationId, conversationId))
        .orderBy(claudeSessionEntries.id);

      assert.deepEqual(
        {
          moved,
          keys: stored.map((row) => row.blobKeys?.length ?? 0),
          loaded: yield* restoredSessionEntries(page.entries),
        },
        { moved: 1, keys: [1, 0], loaded: [image, plain] },
      );
    }),
  );

  it.effect(
    "passes an entry changed while its strings were written, and moves it on the recheck",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const conversationId = yield* openAgentConversation(userId, yield* openWorkspace(userId));
        const db = yield* Database;
        const changed = toolResult(randomBytes(9_000).toString("base64"));

        const [row] = yield* db
          .insert(claudeSessionEntries)
          .values({ conversationId, ...KEY, entry: toolResult(PNG_BASE64) })
          .returning({ id: claudeSessionEntries.id });

        const store = yield* Effect.service(BlobStore);

        const changing = {
          ...store,
          put: (pathname: string, bytes: Uint8Array, contentType: string) =>
            Effect.andThen(
              Effect.orDie(
                db
                  .update(claudeSessionEntries)
                  .set({ entry: changed })
                  .where(eq(claudeSessionEntries.id, row?.id ?? 0)),
              ),
              store.put(pathname, bytes, contentType),
            ),
        };

        const stored = db
          .select({ entry: claudeSessionEntries.entry, blobKeys: claudeSessionEntries.blobKeys })
          .from(claudeSessionEntries)
          .where(eq(claudeSessionEntries.id, row?.id ?? 0));

        yield* restartedBackfill;
        yield* Effect.provideService(moveSessionEntriesToBlob(), BlobStore, changing);
        const [passed] = yield* stored;
        yield* moveSessionEntriesToBlob();
        yield* moveSessionEntriesToBlob();
        const page = yield* loadSessionEntryPage(userId, conversationId, KEY, null);
        const [rechecked] = yield* stored;

        assert.deepEqual(
          {
            passed,
            keys: rechecked?.blobKeys?.length,
            loaded: yield* restoredSessionEntries(page.entries),
          },
          { passed: { entry: changed, blobKeys: null }, keys: 1, loaded: [changed] },
        );
      }),
  );
});
