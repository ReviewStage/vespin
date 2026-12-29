import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { DeviceDatabase, MemberDatabase } from "@repo/database/core/scoped-db";
import {
  answerDeviceAgentRequest,
  deviceAgentAnswerBytes,
  deviceAgentAnswerOf,
  deviceAgentRequestAwaitsAnswer,
  type StoredDeviceAgentAnswer,
} from "@repo/database/models/device-agent-store";
import {
  keepMachineCommandRecording,
  machineCommandAwaitsRecording,
  machineCommandRecording,
} from "@repo/database/models/machine-command-store";
import type { DeviceAgentAnswer } from "@repo/features/device-agent-wire";
import { MP4_TYPE } from "@repo/features/video-signature";
import { Effect, Exit, Option } from "effect";
import { settleUploads } from "./attachment-uploads.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
  logBlobStoreFailure,
} from "./blob-store.js";

const ANSWER_TYPE = "application/octet-stream";

type QueueBytesEffect<A> = Effect.Effect<A, StoreFailure | BlobStoreFailure, DatabaseServices>;

interface StoredObject {
  readonly blobKey: string;
  readonly byteCount: number;
}

interface StoredBytes {
  readonly blobKey: string | null;
  readonly bytes: Uint8Array | null;
}

function putThenNamed(
  awaited: QueueBytesEffect<boolean>,
  object: { readonly id: string; readonly folder: string; readonly contentType: string },
  bytes: Uint8Array,
  name: (stored: StoredObject) => QueueBytesEffect<boolean>,
): QueueBytesEffect<boolean> {
  const { id, folder, contentType } = object;
  const blobKey = `${folder}/${randomUUID()}`;

  const kept = Effect.flatMap(BlobStore, (store) => store.put(blobKey, bytes, contentType)).pipe(
    Effect.andThen(name({ blobKey, byteCount: bytes.byteLength })),
    Effect.onExit((exit) =>
      Exit.isSuccess(exit) && exit.value ? Effect.void : settleUploads([{ id, keys: [blobKey] }]),
    ),
  );

  return Effect.flatMap(awaited, (waits) => (waits ? kept : Effect.succeed(false)));
}

function bytesOf({
  blobKey,
  bytes,
}: StoredBytes): Effect.Effect<Uint8Array | null, BlobStoreFailure> {
  if (blobKey === null) return Effect.succeed(bytes);

  return Effect.gen(function* () {
    const found = yield* (yield* BlobStore).get(blobKey);

    if (Option.isSome(found)) return found.value;

    return yield* new BlobStoreFailure({
      operation: BLOB_STORE_OPERATION.GET,
      reason: BLOB_STORE_FAILURE.REQUEST,
      pathnames: [blobKey],
    });
  });
}

export function storeMachineCommandRecording(
  db: MemberDatabase,
  id: string,
  mp4: Uint8Array,
): QueueBytesEffect<boolean> {
  return putThenNamed(
    machineCommandAwaitsRecording(db, id),
    { id, folder: `machine-command/${db.userId}/${id}/recording`, contentType: MP4_TYPE },
    mp4,
    (stored) => keepMachineCommandRecording(db, id, stored),
  );
}

export function readMachineCommandRecording(
  userId: string,
  id: string,
): QueueBytesEffect<Uint8Array | undefined> {
  return Effect.flatMap(machineCommandRecording(userId, id), (row) =>
    Option.isNone(row)
      ? Effect.succeed(undefined)
      : bytesOf(row.value).pipe(
          Effect.map((bytes) => bytes ?? undefined),
          Effect.catch((failure) => Effect.as(logBlobStoreFailure(failure), undefined)),
        ),
  );
}

export function storeDeviceAgentAnswer(
  db: DeviceDatabase,
  id: string,
  answer: DeviceAgentAnswer,
): QueueBytesEffect<boolean> {
  const bytes = deviceAgentAnswerBytes(answer);

  if (bytes === null) return answerDeviceAgentRequest(db, id, null);

  return putThenNamed(
    deviceAgentRequestAwaitsAnswer(db, id),
    { id, folder: `device-agent-request/${db.userId}/${id}/bytes`, contentType: ANSWER_TYPE },
    bytes,
    (stored) => answerDeviceAgentRequest(db, id, stored),
  );
}

export function readDeviceAgentAnswer(
  stored: StoredDeviceAgentAnswer,
): QueueBytesEffect<DeviceAgentAnswer> {
  return Effect.flatMap(bytesOf(stored), (bytes) => deviceAgentAnswerOf(stored.kind, bytes));
}
