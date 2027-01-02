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
import { keepLandedMediaMany } from "../storage/attachment-keeps.js";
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
    ? landedClientUpload(userId, file).pipe(
        Effect.tap((landed) =>
          Option.isNone(landed) ? Effect.logWarning(UPLOAD_REFUSAL.NOT_LANDED) : Effect.void,
        ),
        Effect.map((landed) => ({ name: file.name, landed })),
      )
    : Effect.succeed(file);
}

function keptRead(target: ConversationTarget, read: readonly (HandedFile | ReadUpload)[]) {
  return Effect.gen(function* () {
    const landed = read.flatMap((file) =>
      "landed" in file && Option.isSome(file.landed)
        ? [{ name: file.name, ...file.landed.value }]
        : [],
    );

    const kept = (yield* keepLandedMediaMany(target, landed)).values();
    const files: HandedFile[] = [];

    for (const file of read) {
      if (!("landed" in file)) {
        files.push(file);
      } else if (Option.isSome(file.landed)) {
        const one = kept.next().value;

        if (one !== undefined && Option.isSome(one)) files.push(one.value);
        else yield* Effect.logWarning(UPLOAD_REFUSAL.NOT_MEDIA);
      }
    }

    return files;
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
      (read) => keptRead(target, read),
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

    if (kept.value.length < files.length) return yield* Effect.fail(HOSTED_REFUSAL.UPLOAD_NOT_KEPT);

    return kept.value;
  });
}

export function handedFilesOrNone(
  userId: string,
  target: ConversationTarget,
  files: readonly MessageAttachment[] | undefined,
): Effect.Effect<readonly HandedFile[] | undefined, HostedRefusal, DatabaseServices> {
  return files === undefined ? Effect.succeed(undefined) : handedFilesOf(userId, target, files);
}
