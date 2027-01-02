import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import { attachment } from "@repo/database/schemas/attachment";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { getTestDB, openAccount, openManagerAgent } from "@repo/database/testing";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { PICTURE_OMISSION } from "@repo/features/conversation-picture-wire";
import { pngBytes } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { ConfigProvider, Deferred, Effect, Layer } from "effect";
import { AUTH_SECRET_ENVIRONMENT } from "../auth/auth-deployment.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../storage/blob-store.js";
import { CLIENT_UPLOAD_PURPOSE, presignClientUpload } from "../storage/client-uploads.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { keptHandedImages } from "./attached-files.js";
import { handedFilesOf } from "./uploaded-files.js";

const blobs = memoryBlobStore();

const services = Layer.mergeAll(
  getTestDB(),
  blobs.layer,
  ConfigProvider.layer(
    ConfigProvider.fromEnvRecord({
      [AUTH_SECRET_ENVIRONMENT.SESSION_SECRET]: "fixture-session-secret-for-handed-files",
    }),
  ),
);

const openTarget = Effect.gen(function* () {
  const manager = yield* openManagerAgent(yield* openAccount);

  return { userId: manager.userId, conversationId: manager.conversationId };
});

const inlinePng = (name: string, width: number): HandedFile => ({
  name,
  mediaType: AGENT_ATTACHMENT_TYPE.PNG,
  data: Buffer.from(pngBytes(width, 3)).toString("base64"),
});

const heldUntil = (count: number) =>
  Effect.gen(function* () {
    const together = yield* Deferred.make<void>();
    let started = 0;

    return Effect.suspend((): Effect.Effect<void> => {
      started += 1;

      return started === count
        ? Effect.asVoid(Deferred.succeed(together, undefined))
        : Deferred.await(together);
    });
  });

it.layer(services)("files handed to an agent", (it) => {
  it.effect("inline images are stored at once and kept in the order attached", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const store = yield* BlobStore;
      const gate = yield* heldUntil(3);

      const note: HandedFile = {
        name: "notes.txt",
        mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
        data: Buffer.from("words").toString("base64"),
      };

      const broken: HandedFile = { ...note, name: "b.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG };

      const handed = yield* keptHandedImages(target, [
        inlinePng("a.png", 11),
        note,
        broken,
        inlinePng("c.png", 12),
        inlinePng("d.png", 13),
      ]).pipe(
        Effect.provideService(BlobStore, {
          ...store,
          put: (...put) => Effect.andThen(gate, store.put(...put)),
        }),
      );

      expect(handed.map(({ name, kept }) => [name, kept])).toEqual([
        ["a.png", { id: expect.any(String), width: 11, height: 3 }],
        ["notes.txt", undefined],
        ["b.png", { omitted: PICTURE_OMISSION.UNSUPPORTED }],
        ["c.png", { id: expect.any(String), width: 12, height: 3 }],
        ["d.png", { id: expect.any(String), width: 13, height: 3 }],
      ]);
    }),
  );

  it.effect("one image that cannot be stored keeps none, and every upload is tombstoned", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const store = yield* BlobStore;
      const gate = yield* heldUntil(3);
      const reached: string[] = [];

      const failure = yield* keptHandedImages(target, [
        inlinePng("a.png", 21),
        inlinePng("b.png", 22),
        inlinePng("c.png", 23),
      ]).pipe(
        Effect.provideService(BlobStore, {
          ...store,
          put: (pathname, bytes, contentType) => {
            reached.push(pathname);

            return Effect.andThen(
              gate,
              pathname === reached[1]
                ? Effect.fail(
                    new BlobStoreFailure({
                      operation: BLOB_STORE_OPERATION.PUT,
                      reason: BLOB_STORE_FAILURE.REQUEST,
                      pathnames: [pathname],
                    }),
                  )
                : store.put(pathname, bytes, contentType),
            );
          },
        }),
        Effect.flip,
      );

      const db = yield* Database;

      const rows = yield* db
        .select({ id: attachment.id })
        .from(attachment)
        .where(eq(attachment.conversationId, target.conversationId));

      const tombstones = yield* db
        .select({ key: attachmentBlobTombstone.key })
        .from(attachmentBlobTombstone);

      expect(failure._tag).toBe("BlobStoreFailure");
      expect(rows).toEqual([]);
      expect(reached).toHaveLength(3);
      expect(tombstones.map(({ key }) => key)).toEqual(expect.arrayContaining(reached));
    }),
  );

  it.effect("uploaded files are read at once, kept in order, and refused when one is gone", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const store = yield* BlobStore;

      const uploaded = (name: string, width: number) =>
        Effect.gen(function* () {
          const bytes = pngBytes(width, 3);
          const mediaType = AGENT_ATTACHMENT_TYPE.PNG;

          const presigned = yield* presignClientUpload(target.userId, {
            purpose: CLIENT_UPLOAD_PURPOSE.ATTACHMENT,
            mediaType,
            byteCount: bytes.byteLength,
          });

          blobs.acceptUpload(presigned.url, mediaType, bytes);

          return {
            file: { name, mediaType, upload: presigned.upload, byteCount: bytes.byteLength },
            stored: new URL(presigned.url).pathname.slice(1),
          };
        });

      const first = yield* uploaded("a.png", 31);
      const second = yield* uploaded("c.png", 32);
      const third = yield* uploaded("d.png", 33);
      const files = [first.file, inlinePng("b.png", 34), second.file, third.file];

      const handedTogether = Effect.gen(function* () {
        const gate = yield* heldUntil(3);

        return yield* handedFilesOf(target.userId, target, files).pipe(
          Effect.provideService(BlobStore, {
            ...store,
            stream: (pathname) => Effect.andThen(gate, store.stream(pathname)),
          }),
        );
      });

      const handed = yield* handedTogether;

      expect(handed.map(({ name, stored }) => [name, stored?.blobKey])).toEqual([
        ["a.png", first.stored],
        ["b.png", undefined],
        ["c.png", second.stored],
        ["d.png", third.stored],
      ]);

      blobs.objects.delete(second.stored);

      assert.deepEqual(yield* Effect.flip(handedTogether), HOSTED_REFUSAL.UPLOAD_NOT_KEPT);
    }),
  );
});
