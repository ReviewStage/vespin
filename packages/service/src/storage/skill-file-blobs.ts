import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type InstalledSkillFile,
  nameSkillFileBlob,
  readUncopiedSkillFiles,
  type SkillFileBody,
  type StoredSkillFile,
} from "@repo/database/models/installed-skill-store";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import { Effect, Option } from "effect";
import { AttachmentUploads, withAttachmentUploads } from "./attachment-uploads.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "./blob-store.js";

const SKILL_FILE_BLOB = {
  PATH_PREFIX: "skill-files/",
  CONTENT_TYPE: "application/octet-stream",
  AT_ONCE: 8,
  BACKFILL_BATCH: 50,
} as const;

const putSkillFile = (id: string, bytes: Uint8Array) =>
  Effect.gen(function* () {
    const blobKey = `${SKILL_FILE_BLOB.PATH_PREFIX}${id}`;
    yield* (yield* AttachmentUploads).record({ id, keys: [blobKey] });
    yield* (yield* BlobStore).put(blobKey, bytes, SKILL_FILE_BLOB.CONTENT_TYPE);

    return blobKey;
  });

export function putSkillFiles(
  files: readonly InstalledSkillFile[],
): Effect.Effect<readonly StoredSkillFile[], BlobStoreFailure, AttachmentUploads> {
  return Effect.forEach(
    files,
    (file) =>
      Effect.map(putSkillFile(randomUUID(), file.bytes), (blobKey) => ({ ...file, blobKey })),
    { concurrency: SKILL_FILE_BLOB.AT_ONCE },
  );
}

export function skillFileBytes(body: SkillFileBody): Effect.Effect<Uint8Array, BlobStoreFailure> {
  if (body.blobKey === null) return Effect.succeed(body.bytes);
  const { blobKey } = body;

  return Effect.flatMap(
    Effect.flatMap(BlobStore, (store) => store.get(blobKey)),
    Option.match({
      onNone: () =>
        Effect.fail(
          new BlobStoreFailure({
            operation: BLOB_STORE_OPERATION.GET,
            reason: BLOB_STORE_FAILURE.REQUEST,
            pathnames: [blobKey],
          }),
        ),
      onSome: Effect.succeed,
    }),
  );
}

export const copySkillFilesToBlob: Effect.Effect<
  number,
  TaskStoreFailure | BlobStoreFailure,
  DatabaseServices
> = Effect.gen(function* () {
  let copied = 0;

  while (true) {
    const batch = yield* readUncopiedSkillFiles(SKILL_FILE_BLOB.BACKFILL_BATCH);

    if (batch.length === 0) return copied;

    yield* withAttachmentUploads(
      Effect.forEach(
        batch,
        ({ id, bytes }) =>
          Effect.flatMap(putSkillFile(id, bytes), (blobKey) => nameSkillFileBlob(id, blobKey)),
        { concurrency: SKILL_FILE_BLOB.AT_ONCE, discard: true },
      ),
    );
    copied += batch.length;
  }
});
