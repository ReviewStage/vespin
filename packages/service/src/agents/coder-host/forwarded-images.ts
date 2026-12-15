import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_BOUNDS, type AgentAttachment } from "@repo/features/agent-wire";
import {
  conversationMediaTypeSchema,
  isPlayedType,
  MEDIA_EXTENSION,
} from "@repo/features/conversation-picture-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { wireUuidSchema } from "../../core.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { readNamedFile } from "./inbox-kept-picture.js";

const FORWARDED_IMAGE_REFUSAL = {
  UNREACHED: "unreached",
  PLAYED: "played",
  TOO_LARGE: "too-large",
  TOO_MUCH: "too-much",
} as const;

export type ForwardedImageRefusal =
  | { readonly kind: typeof FORWARDED_IMAGE_REFUSAL.UNREACHED; readonly id: string }
  | { readonly kind: typeof FORWARDED_IMAGE_REFUSAL.PLAYED; readonly id: string }
  | {
      readonly kind: typeof FORWARDED_IMAGE_REFUSAL.TOO_LARGE;
      readonly id: string;
      readonly bytes: number;
    }
  | { readonly kind: typeof FORWARDED_IMAGE_REFUSAL.TOO_MUCH; readonly bytes: number };

export interface ImageForwarder {
  readonly userId: string;
  readonly organizationId: string;
  readonly conversationId: string | undefined;
}

const isConversationMediaType = Schema.is(conversationMediaTypeSchema);

function megabytes(bytes: number): string {
  return `${Math.ceil(bytes / 100_000) / 10} MB`;
}

export function forwardedImagesInput(handedWith: string) {
  return describeWire(
    Schema.Array(wireUuidSchema).check(Schema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS)),
    `Pictures handed to the agent ${handedWith}: at most ` +
      `${AGENT_BOUNDS.MAX_ATTACHMENTS} ids of pictures in your own conversation, such as one ` +
      `${AGENT_TOOL.SHOW_MEDIA} kept, or that another agent of your workspace showed with ` +
      `${AGENT_TOOL.SHOW_MEDIA}, by the id it answered, each at most ${megabytes(AGENT_BOUNDS.MAX_IMAGE_BYTES)} and all of them ` +
      `${megabytes(AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES)} together; a larger one is refused.`,
  );
}

export function forwardedImages(
  forwarder: ImageForwarder,
  ids: readonly string[],
): Effect.Effect<
  Result.Result<readonly AgentAttachment[], ForwardedImageRefusal>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const named = [...new Set(ids)];

    if (named.length === 0) return Result.succeed([]);
    const files: AgentAttachment[] = [];
    let total = 0;

    for (const id of named) {
      const picture = yield* readNamedFile(forwarder, id);

      if (picture === undefined || Option.isNone(picture)) {
        return Result.fail({ kind: FORWARDED_IMAGE_REFUSAL.UNREACHED, id });
      }

      const { contentType, body } = picture.value.file;

      if (!isConversationMediaType(contentType)) {
        return Result.fail({ kind: FORWARDED_IMAGE_REFUSAL.UNREACHED, id });
      }

      if (isPlayedType(contentType))
        return Result.fail({ kind: FORWARDED_IMAGE_REFUSAL.PLAYED, id });
      const read = yield* attachmentBytes(body);

      if (Option.isNone(read)) return Result.fail({ kind: FORWARDED_IMAGE_REFUSAL.UNREACHED, id });
      const bytes = read.value;

      if (bytes.byteLength > AGENT_BOUNDS.MAX_IMAGE_BYTES) {
        return Result.fail({
          kind: FORWARDED_IMAGE_REFUSAL.TOO_LARGE,
          id,
          bytes: bytes.byteLength,
        });
      }

      total += bytes.byteLength;
      files.push({
        name: `${id}.${MEDIA_EXTENSION[contentType]}`,
        mediaType: contentType,
        data: Buffer.from(bytes).toString("base64"),
      });
    }

    if (total > AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES) {
      return Result.fail({ kind: FORWARDED_IMAGE_REFUSAL.TOO_MUCH, bytes: total });
    }

    return Result.succeed(files);
  });
}

export function forwardedImageRefusalWords(refusal: ForwardedImageRefusal): string {
  switch (refusal.kind) {
    case FORWARDED_IMAGE_REFUSAL.UNREACHED:
      return (
        `attachment ${refusal.id} is no picture you can hand on. Name a picture of your own ` +
        `conversation, such as one ${AGENT_TOOL.SHOW_MEDIA} kept, or one another agent of your ` +
        `workspace showed with ${AGENT_TOOL.SHOW_MEDIA} that you may read, by the id it answered.`
      );
    case FORWARDED_IMAGE_REFUSAL.PLAYED:
      return (
        `attachment ${refusal.id} is a video or a sound clip, and only a picture, a PNG, JPEG, ` +
        "or WebP, is handed to another agent."
      );
    case FORWARDED_IMAGE_REFUSAL.TOO_LARGE:
      return (
        `attachment ${refusal.id} is ${megabytes(refusal.bytes)}, past the ` +
        `${megabytes(AGENT_BOUNDS.MAX_IMAGE_BYTES)} an image handed to another agent may ` +
        "be. It is not made smaller for you: hand on a smaller picture."
      );
    case FORWARDED_IMAGE_REFUSAL.TOO_MUCH:
      return (
        `the images come to ${megabytes(refusal.bytes)} together, past the ` +
        `${megabytes(AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES)} one message may carry: hand on fewer.`
      );
  }
}
