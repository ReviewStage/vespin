import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { AttachmentBody } from "@repo/database/models/attachment-body";
import {
  readOwnConversationPicture,
  readShownAgentPicture,
} from "@repo/database/models/conversation-pictures";
import { readWorkspaceDescriptionAttachment } from "@repo/database/models/description-attachments";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  type DescriptionAttachmentRef,
  descriptionAttachmentOf,
} from "@repo/features/description-attachment-link";
import {
  INBOX_PICTURE_IN_WORDS,
  inboxPictureDestination,
} from "@repo/features/inbox-attachment-link";
import { INBOX_FILE_TYPE } from "@repo/features/inbox-wire";
import { insideCode } from "@repo/features/mention-link";
import type { RecordingComparisonWire, RecordingMark } from "@repo/features/recording-wire";
import { isLowercaseUuid } from "@repo/wire";
import { Effect, Option, Result } from "effect";
import type { InboxBodyPicture, KeptRecordingPair } from "../../inbox/inbox-store.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";

export const KEPT_PICTURE_REFUSAL = {
  UNREACHED: `Not posted: a picture names no picture you may read: none in your own conversation, such as one handed to you with ${AGENT_TOOL.MESSAGE_AGENT} images, none an agent of your workspace showed with ${AGENT_TOOL.SHOW_MEDIA}, by the id it answered, and none of a task's description, by its address:`,
  PDF: "Not posted: a picture names a description's PDF, which a post does not copy; draw a picture, a recording, or a sound clip:",
} as const;

type KeptSource = { readonly shown: string } | { readonly description: DescriptionAttachmentRef };

function keptSourceOf(destination: string): KeptSource | undefined {
  if (isLowercaseUuid(destination)) return { shown: destination };
  const description = descriptionAttachmentOf(destination);

  return description === undefined ? undefined : { description };
}

export function keptAddressesIn(text: string): readonly string[] {
  const addresses = new Set<string>();

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    const destination = inboxPictureDestination(match[2] ?? "");

    if (insideCode(text, match.index) || descriptionAttachmentOf(destination) === undefined) {
      continue;
    }

    addresses.add(destination);
  }

  return [...addresses];
}

interface KeptFile {
  readonly contentType: InboxBodyPicture["contentType"];
  readonly body: AttachmentBody;
  readonly phone: AttachmentBody | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: RecordingComparisonWire | undefined;
}

type KeptReader = (
  id: string,
) => Effect.Effect<Option.Option<KeptFile>, StoreFailure, DatabaseServices>;

function marksOf(file: KeptFile): { readonly marks: readonly RecordingMark[] } | undefined {
  return file.marks === undefined || file.marks.length === 0 ? undefined : { marks: file.marks };
}

function keptPairOf(
  file: KeptFile,
  read: KeptReader,
): Effect.Effect<
  { readonly pair: KeptRecordingPair } | undefined,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const { comparison } = file;

  if (comparison === undefined) return Effect.succeed(undefined);

  return Effect.gen(function* () {
    const found = yield* read(comparison.beforeId);

    if (Option.isNone(found)) return undefined;
    const bytes = yield* keptBytesOf(found.value);

    if (Option.isNone(bytes)) return undefined;

    const before = {
      name: comparison.beforeId,
      contentType: found.value.contentType,
      bytes: bytes.value.bytes,
      mp4Bytes: bytes.value.mp4Bytes,
      ...marksOf(found.value),
    };

    return {
      pair: {
        before,
        ...(comparison.beforeLabel === undefined
          ? undefined
          : { beforeLabel: comparison.beforeLabel }),
        ...(comparison.afterLabel === undefined
          ? undefined
          : { afterLabel: comparison.afterLabel }),
      },
    };
  });
}

function keptBytesOf(
  file: KeptFile,
): Effect.Effect<
  Option.Option<{ readonly bytes: Uint8Array; readonly mp4Bytes: Uint8Array | undefined }>,
  BlobStoreFailure
> {
  return Effect.gen(function* () {
    const bytes = yield* attachmentBytes(file.body);

    if (Option.isNone(bytes)) return Option.none();

    if (file.phone === undefined) return Option.some({ bytes: bytes.value, mp4Bytes: undefined });
    const mp4Bytes = yield* attachmentBytes(file.phone);

    return Option.some({ bytes: bytes.value, mp4Bytes: Option.getOrUndefined(mp4Bytes) });
  });
}

function keptFileOf(
  poster: { readonly userId: string; readonly organizationId: string },
  source: KeptSource,
): Effect.Effect<Option.Option<KeptFile>, StoreFailure, DatabaseServices> {
  if ("shown" in source) return readShownAgentPicture(poster, source.shown);

  return readWorkspaceDescriptionAttachment(poster, source.description);
}

export function readKeptPicture(
  poster: { readonly userId: string; readonly organizationId: string },
  destination: string,
): Effect.Effect<
  Result.Result<InboxBodyPicture, string> | undefined,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const source = keptSourceOf(destination);

  if (source === undefined) return Effect.succeed(undefined);
  const id = "shown" in source ? source.shown : source.description.attachmentId;
  const unreached = Result.fail(`${KEPT_PICTURE_REFUSAL.UNREACHED} ${destination}`);

  return Effect.gen(function* () {
    const found = yield* keptFileOf(poster, source);

    if (Option.isNone(found)) return unreached;
    const { contentType } = found.value;

    if (contentType === INBOX_FILE_TYPE.PDF) {
      return Result.fail(`${KEPT_PICTURE_REFUSAL.PDF} ${destination}`);
    }

    const read = yield* keptBytesOf(found.value);

    if (Option.isNone(read)) return unreached;

    const pair =
      "shown" in source
        ? yield* keptPairOf(found.value, (beforeId) => readShownAgentPicture(poster, beforeId))
        : undefined;

    return Result.succeed({
      path: destination,
      name: id,
      contentType,
      bytes: read.value.bytes,
      mp4Bytes: read.value.mp4Bytes,
      ...marksOf(found.value),
      ...pair,
    });
  });
}

export function readOwnPicture(
  poster: { readonly conversationId: string },
  destination: string,
): Effect.Effect<InboxBodyPicture | undefined, StoreFailure | BlobStoreFailure, DatabaseServices> {
  if (!isLowercaseUuid(destination)) return Effect.succeed(undefined);

  return Effect.gen(function* () {
    const found = yield* readOwnConversationPicture(poster.conversationId, destination);

    if (Option.isNone(found)) return undefined;
    const read = yield* keptBytesOf(found.value);

    if (Option.isNone(read)) return undefined;

    const pair = yield* keptPairOf(found.value, (beforeId) =>
      readOwnConversationPicture(poster.conversationId, beforeId),
    );

    return {
      path: destination,
      name: destination,
      contentType: found.value.contentType,
      bytes: read.value.bytes,
      mp4Bytes: read.value.mp4Bytes,
      ...marksOf(found.value),
      ...pair,
    };
  });
}

export function readNamedPicture(
  poster: {
    readonly userId: string;
    readonly organizationId: string;
    readonly conversationId: string;
  },
  destination: string,
): Effect.Effect<
  Result.Result<InboxBodyPicture, string> | undefined,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  return Effect.flatMap(readOwnPicture(poster, destination), (own) =>
    own === undefined ? readKeptPicture(poster, destination) : Effect.succeed(Result.succeed(own)),
  );
}
