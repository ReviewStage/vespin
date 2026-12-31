import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { tombstoneBlob } from "@repo/database/models/attachment-blob-tombstones";
import {
  keepMachineCommandRecording,
  machineCommandRecording,
} from "@repo/database/models/machine-command-store";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { Effect, Exit, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { BlobStore, type BlobStoreFailure } from "./blob-store.js";

const PATH_PREFIX = "machine-recordings/";

export function keepMachineRecording(
  db: MemberDatabase,
  commandId: string,
  mp4: Uint8Array,
): Effect.Effect<boolean, StoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const store = yield* BlobStore;
    const blobKey = `${PATH_PREFIX}${randomUUID()}`;

    return yield* store.put(blobKey, mp4, CONVERSATION_MEDIA_TYPE.MP4).pipe(
      Effect.andThen(
        keepMachineCommandRecording(db, commandId, { blobKey, byteCount: mp4.byteLength }),
      ),
      Effect.onExit((exit) =>
        Exit.isSuccess(exit) && exit.value
          ? Effect.void
          : tombstoneBlob(blobKey).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
      ),
    );
  });
}

export function readMachineRecording(
  userId: string,
  commandId: string,
): Effect.Effect<Option.Option<Uint8Array>, StoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const blobKey = yield* machineCommandRecording(userId, commandId);

    if (Option.isNone(blobKey)) return Option.none();

    return yield* (yield* BlobStore).get(blobKey.value);
  });
}
