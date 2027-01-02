import type { DatabaseServices } from "@repo/database/core/query";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  inlineAttachmentsOf,
  isUploadedAttachment,
  type MessageAttachment,
} from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import { FAN_OUT } from "../fan-out.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { keepLandedMedia } from "../storage/attachment-keeps.js";
import { type AttachmentUploads, withAttachmentUploads } from "../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";
import {
  type ClientUploadUnkeyed,
  type LandedClientUpload,
  landedClientUpload,
} from "../storage/client-uploads.js";

const UPLOAD_REFUSAL = {
  NOT_LANDED:
    "A member's uploaded file was not found where its token names, or its token is not theirs.",
  NOT_MEDIA:
    "A member's uploaded file is not an image, video, or audio clip its conversation can keep.",
  UNKEYED: "A member's uploaded file cannot be checked without the session secret.",
} as const;

interface ReadUpload {
  readonly name: string;
  readonly landed: Option.Option<LandedClientUpload>;
}

function readFile(
  userId: string,
  file: MessageAttachment,
): Effect.Effect<
  HandedFile | ReadUpload,
  BlobStoreFailure | ClientUploadUnkeyed,
  AttachmentUploads
> {
  return isUploadedAttachment(file)
    ? Effect.map(landedClientUpload(userId, file), (landed) => ({ name: file.name, landed }))
    : Effect.succeed(file);
}

function keptUpload(target: ConversationTarget, { name, landed }: ReadUpload) {
  return Effect.gen(function* () {
    if (Option.isNone(landed)) {
      yield* Effect.logWarning(UPLOAD_REFUSAL.NOT_LANDED);

      return Option.none<HandedFile>();
    }

    const kept = yield* keepLandedMedia(target, { name, ...landed.value });

    if (Option.isNone(kept)) yield* Effect.logWarning(UPLOAD_REFUSAL.NOT_MEDIA);

    return kept;
  });
}

function keptFiles(
  userId: string,
  target: ConversationTarget,
  files: readonly MessageAttachment[],
) {
  return withAttachmentUploads(
    Effect.flatMap(
      Effect.forEach(files, (file) => readFile(userId, file), { concurrency: FAN_OUT.STORAGE }),
      (read) =>
        Effect.forEach(read, (file) =>
          "landed" in file ? keptUpload(target, file) : Effect.succeed(Option.some(file)),
        ),
    ),
  );
}

export function handedFilesOf(
  userId: string,
  target: ConversationTarget,
  files: readonly MessageAttachment[],
): Effect.Effect<readonly HandedFile[], HostedRefusal, DatabaseServices> {
  if (!files.some(isUploadedAttachment)) {
    return Effect.succeed(inlineAttachmentsOf(files));
  }

  return Effect.gen(function* () {
    const kept = yield* hostedStoreOrUnavailable(
      keptFiles(userId, target, files).pipe(
        Effect.map(Option.some),
        Effect.catchTag("ClientUploadUnkeyed", () =>
          Effect.as(Effect.logError(UPLOAD_REFUSAL.UNKEYED), Option.none()),
        ),
      ),
    );

    if (Option.isNone(kept)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    const handed = kept.value.flatMap((file) => (Option.isSome(file) ? [file.value] : []));

    if (handed.length < files.length) return yield* Effect.fail(HOSTED_REFUSAL.UPLOAD_NOT_KEPT);

    return handed;
  });
}

export function handedFilesOrNone(
  userId: string,
  target: ConversationTarget,
  files: readonly MessageAttachment[] | undefined,
): Effect.Effect<readonly HandedFile[] | undefined, HostedRefusal, DatabaseServices> {
  return files === undefined ? Effect.succeed(undefined) : handedFilesOf(userId, target, files);
}
