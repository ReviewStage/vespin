import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { ATTACHMENT_BODY, type AttachmentBody } from "@repo/database/models/attachment-body";
import { readConversationPicture } from "@repo/database/models/conversation-pictures";
import type { ConversationMediaType } from "@repo/features/conversation-picture-wire";
import { Effect, Option } from "effect";
import { BlobStore, type BlobStoreFailure } from "./blob-store.js";

export function attachmentBytes(
  body: AttachmentBody,
): Effect.Effect<Option.Option<Uint8Array>, BlobStoreFailure> {
  return Effect.gen(function* () {
    if (body.kind === ATTACHMENT_BODY.INLINE) return Option.some(body.bytes);
    const store = yield* BlobStore;

    return yield* store.get(body.blobKey);
  });
}

export function readConversationPictureBytes(
  conversationId: string,
  id: string,
): Effect.Effect<
  Option.Option<{ readonly contentType: ConversationMediaType; readonly bytes: Uint8Array }>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const picture = yield* readConversationPicture(conversationId, id);

    if (Option.isNone(picture)) return Option.none();
    const bytes = yield* attachmentBytes(picture.value.body);

    return Option.map(bytes, (read) => ({ contentType: picture.value.contentType, bytes: read }));
  });
}
