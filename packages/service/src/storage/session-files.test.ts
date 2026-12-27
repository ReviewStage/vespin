import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  appendSessionEntries,
  copySessionEntries,
  deleteSessionEntries,
} from "@repo/database/models/claude-session-entries";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { purgeToolResults } from "@repo/database/models/tool-result-purge";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { Duration, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { purgeAttachmentBlobs } from "./attachment-blob-purge.js";
import { sessionFileKept, sessionFileRead, sessionFileUpload } from "./session-files.js";

const blobs = memoryBlobStore();

const opened = Effect.gen(function* () {
  const userId = yield* openAccount;
  const conversationId = yield* openAgentConversation(userId, yield* openWorkspace(userId));

  return {
    userId,
    conversationId,
    key: { projectKey: "-workspace-repository", sessionId: randomUUID() },
  };
});

type Target = Effect.Success<typeof opened>;

const appended = ({ userId, conversationId, key }: Target) =>
  appendSessionEntries(userId, conversationId, key, [
    {
      entry: { type: "user", uuid: randomUUID(), parentUuid: null },
      blobKeys: [],
      blobBytes: 0,
    },
  ]);

const uploaded = (target: Target) =>
  Effect.gen(function* () {
    const { upload } = yield* sessionFileUpload(target);

    if (upload === null) return assert.fail("no upload was offered");
    blobs.acceptUpload(upload.url, "application/gzip", new Uint8Array([1]));

    return { fileId: upload.fileId, path: new URL(upload.url).pathname.slice(1) };
  });

const keptFile = (target: Target) =>
  Effect.gen(function* () {
    yield* appended(target);
    const { fileId, path } = yield* uploaded(target);
    assert.deepEqual(yield* sessionFileKept(target, fileId), { kept: true });

    return path;
  });

const readPath = (target: Target) =>
  Effect.map(sessionFileRead(target), ({ url }) =>
    url === null ? null : new URL(url).pathname.slice(1),
  );

const purgedAfter = (wait: Duration.Duration) =>
  Effect.andThen(TestClock.setTime(Date.now() + Duration.toMillis(wait)), purgeAttachmentBlobs());

it.layer(Layer.mergeAll(getTestDB(), blobs.layer))("a session's file in Blob", (it) => {
  it.effect("is read by its own account, and never read, kept, or deleted by another", () =>
    Effect.gen(function* () {
      const owner = yield* opened;
      const other = yield* opened;
      const path = yield* keptFile(owner);
      const intruder = { ...owner, userId: other.userId };

      assert.deepEqual(yield* sessionFileRead(intruder), { url: null });
      assert.deepEqual(yield* sessionFileUpload(intruder), { upload: null });

      const { fileId } = yield* uploaded(owner);
      assert.deepEqual(yield* sessionFileKept(intruder, fileId), { kept: false });
      yield* appended(other);
      assert.deepEqual(yield* sessionFileKept(other, fileId), { kept: false });

      yield* deleteSessionEntries(other.userId, owner.conversationId, owner.key);
      assert.equal(yield* readPath(owner), path);
    }),
  );

  it.effect("is passed over once the database holds a newer entry, until the next is kept", () =>
    Effect.gen(function* () {
      const target = yield* opened;
      const first = yield* keptFile(target);
      assert.equal(yield* readPath(target), first);

      yield* appended(target);
      assert.equal(yield* readPath(target), null);

      const second = yield* keptFile(target);
      assert.equal(yield* readPath(target), second);

      yield* purgedAfter(Duration.minutes(31));
      assert.deepEqual([blobs.objects.has(first), blobs.objects.has(second)], [false, true]);
    }),
  );

  it.effect("keeps a subagent's file apart from its session's", () =>
    Effect.gen(function* () {
      const main = yield* opened;
      const subagent = { ...main, key: { ...main.key, subpath: "subagents/agent-1" } };
      const paths = [yield* keptFile(main), yield* keptFile(subagent)];

      assert.deepEqual([yield* readPath(main), yield* readPath(subagent)], paths);
    }),
  );

  it.effect("is not kept where its upload never landed", () =>
    Effect.gen(function* () {
      const target = yield* opened;
      yield* appended(target);
      const { upload } = yield* sessionFileUpload(target);

      assert.deepEqual(yield* sessionFileKept(target, upload?.fileId ?? ""), { kept: false });
    }),
  );

  it.effect("is purged 90 days after its last upload", () =>
    Effect.gen(function* () {
      const path = yield* keptFile(yield* opened);

      yield* purgedAfter(Duration.days(89));
      const before = blobs.objects.has(path);
      yield* purgedAfter(Duration.days(91));

      assert.deepEqual([before, blobs.objects.has(path)], [true, false]);
    }),
  );

  it.effect("is purged with its conversation, its session, or a copy over it", () =>
    Effect.gen(function* () {
      const deleted = yield* opened;
      const dropped = yield* opened;
      const replaced = yield* opened;

      const paths = [yield* keptFile(deleted), yield* keptFile(dropped), yield* keptFile(replaced)];

      yield* deleteConversations([deleted.conversationId]);
      yield* deleteSessionEntries(dropped.userId, dropped.conversationId, dropped.key);
      yield* copySessionEntries(yield* opened, replaced.conversationId);
      assert.deepEqual(yield* sessionFileUpload(dropped), { upload: null });
      yield* purgedAfter(Duration.minutes(31));

      assert.deepEqual(
        paths.filter((path) => blobs.objects.has(path)),
        [],
      );
    }),
  );

  it.effect("is not kept once its session is purged, though its runner appends to it again", () =>
    Effect.gen(function* () {
      const target = yield* opened;
      yield* appendSessionEntries(target.userId, target.conversationId, target.key, [
        {
          entry: { type: "user", uuid: randomUUID(), parentUuid: null, text: "purge-mark" },
          blobKeys: [],
          blobBytes: 0,
        },
      ]);
      const { fileId } = yield* uploaded(target);

      yield* purgeToolResults(target.userId, {
        partTypes: [],
        purgedPart: () => undefined,
        sessionMarks: ["purge-mark"],
        workspaceId: undefined,
      });
      assert.deepEqual(yield* sessionFileKept(target, fileId), { kept: false });

      yield* appended(target);
      assert.deepEqual(yield* sessionFileKept(target, fileId), { kept: false });
      assert.deepEqual(yield* sessionFileUpload(target), { upload: null });
    }),
  );
});
