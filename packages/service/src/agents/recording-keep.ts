import type { DatabaseServices } from "@repo/database/core/query";
import type { StoredAttachment } from "@repo/database/models/attachment-body";
import { keepConversationPictures } from "@repo/database/models/conversation-pictures";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  type CONVERSATION_MEDIA_TYPE,
  type KeptPicture,
  PICTURE_OMISSION,
} from "@repo/features/conversation-picture-wire";
import { RECORDING_FAILURE, type RecordingMark } from "@repo/features/recording-wire";
import { sha256Hex } from "@repo/wire";
import { Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { keepPictureBytes } from "../storage/attachment-keeps.js";
import { withAttachmentUploads } from "../storage/attachment-uploads.js";

export const RECORDING_WORDS = {
  [RECORDING_FAILURE.RUNNING]: "a recording already runs: stop it with stop_recording first",
  [RECORDING_FAILURE.NONE]: "no recording runs: start one with record",
  [RECORDING_FAILURE.ENCODER]: "the recording could not be encoded",
  [RECORDING_FAILURE.SLOW]: "the recording is still being encoded; call stop_recording again",
  UNKEPT: "the recording could not be kept just now; call stop_recording again",
} as const;

export function recordingTooLarge(maxBytes: number): string {
  return `the recording would not fit in ${maxBytes / 1_000_000} MB even made small; record a shorter flow`;
}

type RecordingType = typeof CONVERSATION_MEDIA_TYPE.WEBM | typeof CONVERSATION_MEDIA_TYPE.MP4;

export interface RecordingVideo<Type extends RecordingType> {
  readonly bytes: Uint8Array;
  readonly contentType: Type;
  readonly width: number;
  readonly height: number;
  readonly mp4Bytes?: Uint8Array | undefined;
  readonly stored?: StoredAttachment | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
}

function keptVideo<Type extends RecordingType>(
  transcript: ConversationTarget,
  video: RecordingVideo<Type>,
) {
  const { stored, ...bytes } = video;

  const kept =
    stored === undefined
      ? keepPictureBytes(transcript, [bytes])
      : keepConversationPictures(transcript, [
          {
            stored,
            sha256: sha256Hex(video.bytes),
            contentType: video.contentType,
            width: video.width,
            height: video.height,
            ...(video.marks !== undefined && video.marks.length > 0
              ? { marks: video.marks }
              : undefined),
          },
        ]);

  return Effect.map(
    withAttachmentUploads(kept),
    Option.flatMap(([one]) => Option.fromNullishOr(one)),
  );
}

export interface RecordingTake {
  readonly seconds: number;
  readonly caption?: string | undefined;
  readonly path?: string | undefined;
}

interface ToldTake {
  seconds: number;
  caption?: string;
  path?: string;
}

export type KeptRecording<Type extends RecordingType> = {
  readonly seconds: number;
  readonly caption?: string;
  readonly path?: string;
} & (
  | { readonly picture: KeptPicture & { readonly mediaType: Type } }
  | { readonly omitted: typeof PICTURE_OMISSION.LIMIT; readonly byteCount: number }
);

export function keepRecording<Type extends RecordingType>(
  transcript: ConversationTarget,
  video: RecordingVideo<Type>,
  take: RecordingTake,
): Effect.Effect<KeptRecording<Type>, string, DatabaseServices> {
  const told: ToldTake = { seconds: take.seconds };

  if (take.caption !== undefined) told.caption = take.caption;

  if (take.path !== undefined) told.path = take.path;

  return keptVideo(transcript, video).pipe(
    Effect.tapError(logStoreFailure),
    Effect.mapError(() => RECORDING_WORDS.UNKEPT),
    Effect.map(
      (kept): KeptRecording<Type> =>
        Option.isNone(kept)
          ? { ...told, omitted: PICTURE_OMISSION.LIMIT, byteCount: video.bytes.byteLength }
          : { ...told, picture: { ...kept.value, mediaType: video.contentType } },
    ),
  );
}
