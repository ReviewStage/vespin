import { randomUUID } from "node:crypto";
import type {
  InstalledSkillFile,
  StoredSkillFile,
} from "@repo/database/models/installed-skill-store";
import { Effect, Option } from "effect";
import { AttachmentUploads } from "./attachment-uploads.js";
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
} as const;

export function putSkillFiles(
  files: readonly InstalledSkillFile[],
): Effect.Effect<readonly StoredSkillFile[], BlobStoreFailure, AttachmentUploads> {
  return Effect.forEach(
    files,
    ({ path, bytes }) =>
      Effect.gen(function* () {
        const id = randomUUID();
        const blobKey = `${SKILL_FILE_BLOB.PATH_PREFIX}${id}`;
        yield* (yield* AttachmentUploads).record({ id, keys: [blobKey] });
        yield* (yield* BlobStore).put(blobKey, bytes, SKILL_FILE_BLOB.CONTENT_TYPE);

        return { path, byteCount: bytes.byteLength, blobKey };
      }),
    { concurrency: SKILL_FILE_BLOB.AT_ONCE },
  );
}

export function skillFileBytes(blobKey: string): Effect.Effect<Uint8Array, BlobStoreFailure> {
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
