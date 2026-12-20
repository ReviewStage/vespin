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
import { closedPictureDestinations } from "@repo/features/inbox-attachment-link";
import { INBOX_FILE_TYPE } from "@repo/features/inbox-wire";
import { isLinkHome } from "@repo/features/link-home";
import { parsedUrl } from "@repo/features/parsed-url";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { RecordingComparisonWire, RecordingMark } from "@repo/features/recording-wire";
import { isLowercaseUuid } from "@repo/wire";
import { Effect, Option, Result } from "effect";
import type { InboxBodyPicture, KeptRecordingPair } from "../../inbox/inbox-store.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";

export const KEPT_PICTURE_REFUSAL = {
  UNREACHED: `names no picture you may read: none in your own conversation, such as one handed to you with ${AGENT_TOOL.MESSAGE_AGENT} images, none an agent of your workspace showed with ${AGENT_TOOL.SHOW_MEDIA}, by the id it answered, and none of a task's description, by its address:`,
  PDF: "names a description's PDF, which a post does not copy; draw a picture, a recording, or a sound clip:",
  NOT_A_PICTURE: `names a ${PRODUCT_NAME} address that is no picture you may embed; embed the picture by its sandbox path or its ${AGENT_TOOL.SHOW_MEDIA} id instead:`,
  CUT_SHORT: `names an id cut short; write a picture's whole id, 36 characters such as 0b9f6c1e-3d2a-4c5b-8e7f-a1b2c3d4e5f6, as ${AGENT_TOOL.SHOW_MEDIA} answered it, never a prefix of it:`,
} as const;

const CUT_SHORT_ID = /^[0-9a-f]{8}[0-9a-f-]{0,27}$/iu;

type KeptSource = { readonly shown: string } | { readonly description: DescriptionAttachmentRef };

function keptSourceOf(destination: string): KeptSource | undefined {
  if (isLowercaseUuid(destination)) return { shown: destination };
  const description = descriptionAttachmentOf(destination);

  return description === undefined ? undefined : { description };
}

function isVespinAddress(destination: string): boolean {
  const url = parsedUrl(destination);

  return url !== undefined && isLinkHome(url);
}

export function keptAddressesIn(text: string): readonly string[] {
  return closedPictureDestinations(text).filter(isVespinAddress);
}

export function isCutShortId(destination: string): boolean {
  return CUT_SHORT_ID.test(destination);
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

type Reader = { readonly userId: string; readonly organizationId: string };

interface NamedFile {
  readonly id: string;
  readonly file: KeptFile;
  readonly readPair: KeptReader | undefined;
}

function keptFileOf(
  poster: Reader,
  source: KeptSource,
): Effect.Effect<Option.Option<NamedFile>, StoreFailure, DatabaseServices> {
  if ("description" in source) {
    return Effect.map(
      readWorkspaceDescriptionAttachment(poster, source.description),
      Option.map((file) => ({ id: source.description.attachmentId, file, readPair: undefined })),
    );
  }

  const readPair: KeptReader = (beforeId) => readShownAgentPicture(poster, beforeId);

  return Effect.map(
    readShownAgentPicture(poster, source.shown),
    Option.map((file) => ({ id: source.shown, file, readPair })),
  );
}

function ownFileOf(
  poster: { readonly conversationId: string | undefined },
  source: KeptSource,
): Effect.Effect<Option.Option<NamedFile>, StoreFailure, DatabaseServices> {
  const { conversationId } = poster;

  if (conversationId === undefined || !("shown" in source)) return Effect.succeed(Option.none());
  const readPair: KeptReader = (beforeId) => readOwnConversationPicture(conversationId, beforeId);

  return Effect.map(
    readPair(source.shown),
    Option.map((file) => ({ id: source.shown, file, readPair })),
  );
}

export function readNamedFile(
  poster: Reader & { readonly conversationId: string | undefined },
  destination: string,
): Effect.Effect<Option.Option<NamedFile> | undefined, StoreFailure, DatabaseServices> {
  const source = keptSourceOf(destination);

  if (source === undefined) return Effect.succeed(undefined);

  return Effect.flatMap(ownFileOf(poster, source), (own) =>
    Option.isSome(own) ? Effect.succeed(own) : keptFileOf(poster, source),
  );
}

export function readNamedPicture(
  poster: Reader & { readonly conversationId: string | undefined },
  destination: string,
): Effect.Effect<
  Result.Result<InboxBodyPicture, string> | undefined,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const unreached = Result.fail(`${KEPT_PICTURE_REFUSAL.UNREACHED} ${destination}`);

  if (keptSourceOf(destination) === undefined && isVespinAddress(destination)) {
    return Effect.succeed(Result.fail(`${KEPT_PICTURE_REFUSAL.NOT_A_PICTURE} ${destination}`));
  }

  return Effect.gen(function* () {
    const named = yield* readNamedFile(poster, destination);

    if (named === undefined) return undefined;

    if (Option.isNone(named)) return unreached;
    const { id, file, readPair } = named.value;
    const { contentType } = file;

    if (contentType === INBOX_FILE_TYPE.PDF) {
      return Result.fail(`${KEPT_PICTURE_REFUSAL.PDF} ${destination}`);
    }

    const read = yield* keptBytesOf(file);

    if (Option.isNone(read)) return unreached;
    const pair = readPair === undefined ? undefined : yield* keptPairOf(file, readPair);

    return Result.succeed({
      path: destination,
      name: id,
      contentType,
      bytes: read.value.bytes,
      mp4Bytes: read.value.mp4Bytes,
      ...marksOf(file),
      ...pair,
    });
  });
}
