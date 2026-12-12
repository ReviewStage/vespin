import type { StoredAttachment } from "@repo/database/models/attachment-body";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import {
  RECORDING_FAILURE,
  type RecordingFailure,
  type RecordingMark,
} from "@repo/features/recording-wire";
import { MP4_TYPE } from "@repo/features/video-signature";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { Effect, Option } from "effect";
import {
  type ReservedUpload,
  readBackUpload,
  SANDBOX_UPLOAD_SECONDS,
  storeSandboxPhoneCopy,
} from "../storage/attachment-uploads.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../storage/blob-store.js";
import { recordingFileOf, recordingStopOf } from "./browser/sandbox-recorder.js";
import { copyUploaded, phoneVideoUploadAsk } from "./machine/phone-video.js";
import { uploadFileAsk } from "./machine/sandbox-upload.js";

export type SandboxRecordingRead =
  | {
      readonly ok: true;
      readonly seconds: number;
      readonly bytes: Uint8Array;
      readonly path: string;
      readonly stored: StoredAttachment;
      readonly marks: readonly RecordingMark[];
    }
  | { readonly ok: false; readonly reason: RecordingFailure; readonly bytes?: number };

export interface SandboxRecordingAsks {
  readonly stop: CommandAsk;
  readonly locate: CommandAsk;
}

export function readSandboxRecording<E>(
  run: (ask: CommandAsk) => Effect.Effect<CommandRun, E>,
  asks: SandboxRecordingAsks,
  maxBytes: number,
  reserved: ReservedUpload,
): Effect.Effect<SandboxRecordingRead, E | BlobStoreFailure> {
  return Effect.gen(function* () {
    const stopped = recordingStopOf(yield* run(asks.stop));

    if (!stopped.ok) return stopped;

    const file = recordingFileOf(yield* run(asks.locate), maxBytes);
    const encoder = { ok: false, reason: RECORDING_FAILURE.ENCODER } as const;

    if (file === undefined) return encoder satisfies SandboxRecordingRead;
    const store = yield* BlobStore;
    const video = { contentType: CONVERSATION_MEDIA_TYPE.WEBM, maxBytes };

    const presigned = yield* store.presignPut(reserved.blobKey, {
      ...video,
      validForSeconds: SANDBOX_UPLOAD_SECONDS,
    });

    yield* run(uploadFileAsk(file.path, presigned)).pipe(Effect.ignore);
    const landed = yield* readBackUpload(reserved.blobKey, video);

    if (Option.isNone(landed)) {
      return yield* new BlobStoreFailure({
        operation: BLOB_STORE_OPERATION.PUT,
        reason: BLOB_STORE_FAILURE.REQUEST,
        pathnames: [reserved.blobKey],
      });
    }

    const phone = yield* storeSandboxPhoneCopy(MP4_TYPE, reserved, (upload) =>
      Effect.map(run(phoneVideoUploadAsk(file.path, upload)), copyUploaded),
    );

    const stored = {
      id: reserved.id,
      blobKey: reserved.blobKey,
      byteCount: landed.value.byteLength,
      ...(phone === undefined ? undefined : { phone }),
    };

    return {
      ok: true,
      seconds: stopped.seconds,
      path: file.path,
      bytes: landed.value,
      stored,
      marks: stopped.marks,
    } satisfies SandboxRecordingRead;
  });
}
