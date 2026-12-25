import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { AttachmentBody } from "@repo/database/models/attachment-body";
import { readDescriptionAttachment } from "@repo/database/models/description-attachments";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { isAudioType } from "@repo/features/conversation-picture-wire";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import { isPdfFile } from "@repo/features/description-attachment-wire";
import { type InboxAttachmentRef, inboxAttachmentOf } from "@repo/features/inbox-attachment-link";
import { LINK_ORIGIN } from "@repo/features/link-home";
import {
  type PictureType,
  pictureMediaTypeSchema,
  pictureTypeSchema,
} from "@repo/features/picture-wire";
import { type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { Base64 } from "effect/encoding";
import { logStoreFailure } from "../http/store-failure.js";
import { readInboxAttachment } from "../inbox/inbox-store.js";
import { attachmentBytes } from "../storage/attachment-bytes.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";
import type { DescriptionBinding } from "./description-notes.js";

const PICTURE_LOOK = {
  MAX_ADDRESS_CHARS: 512,
} as const;

export const PICTURE_LOOK_REFUSAL = {
  UNREADABLE: "Not looked: name the picture by its address, copied from the text it stands in.",
  ELSEWHERE: "Not looked: that address is not a picture of your workspace that you may see.",
  NO_PICTURE: "Not looked: that description holds no such picture.",
  NO_THREAD_PICTURE: "Not looked: that thread holds no such picture.",
  VIDEO:
    "Not looked: that address is a video, which is never shown to a model. Its alt text and caption in the description's text say what it shows.",
  CLIP: "Not looked: that address is a sound clip, which is never handed to a model. Its alt text and caption in the description's text say what it holds.",
  PDF_ELSEWHERE:
    "Not written: that address is a PDF kept in another task's description, and you may read only the PDFs of your own task's description. Its name is the alt text of its ![name](address) line; ask the member for what you need of it rather than guess at what it holds.",
  PDF_TOO_LARGE: `Not written: that PDF is larger than ${(AGENT_BOUNDS.MAX_PDF_BYTES / 1_000_000).toFixed(1)} MB, the most written into your machine; ask the member for what you need of it rather than guess at what it holds.`,
  PDF_UNWRITTEN:
    "Not written: the PDF could not be written into your machine just now. The call may be made again.",
  UNAVAILABLE: "Not looked: the picture could not be read just now. The call may be made again.",
} as const;

export const PICTURE_LOOK_STATUS = {
  LOOKED: "looked",
  WRITTEN: "written",
  NOT_LOOKED: "not-looked",
} as const;

export type PictureLookResult =
  | {
      readonly status: typeof PICTURE_LOOK_STATUS.LOOKED;
      readonly mediaType: PictureType;
      readonly image: string;
    }
  | { readonly status: typeof PICTURE_LOOK_STATUS.WRITTEN; readonly path: string }
  | { readonly status: typeof PICTURE_LOOK_STATUS.NOT_LOOKED; readonly reason: string };

export type PdfWrite = (pdf: {
  readonly attachmentId: string;
  readonly bytes: Uint8Array;
}) => Effect.Effect<PictureLookResult>;

const THREAD_ADDRESS = `${LINK_ORIGIN}/<workspace>/task/<task>/inbox/<thread>/files/<picture>`;

const LOOK_WORDS = {
  address: `The picture's address exactly as the description's or the thread's text writes it, inside its ![alt](address): ${LINK_ORIGIN}/<workspace>/task/<task>/files/<picture> in a description, or under /plan/ in place of /task/ for a picture written before the rename; ${THREAD_ADDRESS} in a thread's message.`,
  tool: "See one of the pictures in a description of your workspace, your own task's or another's, or in a message of a thread",
  pdf: " A PDF in your own task's description, written ![name.pdf](address) at a description picture's address, is not shown: it is written into your machine and the answer is `written` and its path, which you read with your own tools.",
} as const;

const ADDRESS = Schema.String.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(PICTURE_LOOK.MAX_ADDRESS_CHARS),
);

const LOOK_INPUT = Schema.Struct({ address: describeWire(ADDRESS, LOOK_WORDS.address) });

const readInput = readEither(LOOK_INPUT);

function lookWordsOf(words: { readonly tool: string; readonly pdf: string }): string {
  return (
    `${words.tool} ${AGENT_TOOL.READ_THREAD} reads, such as a screenshot or a mockup, by the address its text writes it at. ` +
    'Every picture is written as ![alt text](address "caption"), and its alt text and caption ' +
    "already say what it shows: look only when they do not tell you enough for what you are " +
    `doing.${words.pdf}`
  );
}

export const LOOK_AT_PICTURE_TOOL = {
  name: AGENT_TOOL.LOOK_AT_PICTURE,
  description: lookWordsOf(LOOK_WORDS),
  inputSchema: LOOK_INPUT,
} as const;

export function lookedTaskOf(input: UnparsedWireValue): string | undefined {
  const read = readInput(input);

  return Result.isSuccess(read)
    ? descriptionAttachmentOf(read.success.address.trim())?.taskId
    : undefined;
}

export function lookedThreadPictureOf(input: UnparsedWireValue): InboxAttachmentRef | undefined {
  const read = readInput(input);

  return Result.isSuccess(read) ? inboxAttachmentOf(read.success.address.trim()) : undefined;
}

export function pictureNotLooked(reason: string): PictureLookResult {
  return { status: PICTURE_LOOK_STATUS.NOT_LOOKED, reason };
}

const isImageType = Schema.is(pictureTypeSchema);

const isPictureMediaType = Schema.is(pictureMediaTypeSchema);

interface StoredFile {
  readonly contentType: string;
  readonly body: AttachmentBody;
}

function withBytes(
  file: StoredFile,
  missing: PictureLookResult,
  use: (bytes: Uint8Array) => Effect.Effect<PictureLookResult>,
): Effect.Effect<PictureLookResult, BlobStoreFailure> {
  return Effect.flatMap(attachmentBytes(file.body), (bytes) =>
    Option.isNone(bytes) ? Effect.succeed(missing) : use(bytes.value),
  );
}

function looked(
  picture: StoredFile,
  missing: PictureLookResult,
): Effect.Effect<PictureLookResult, BlobStoreFailure> {
  const { contentType } = picture;

  if (isAudioType(contentType)) return Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.CLIP));

  if (!isImageType(contentType)) {
    return Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.VIDEO));
  }

  return withBytes(picture, missing, (bytes) =>
    Effect.succeed({
      status: PICTURE_LOOK_STATUS.LOOKED,
      mediaType: contentType,
      image: Base64.encode(bytes),
    }),
  );
}

function lookedFile(
  file: StoredFile,
  attachmentId: string,
  writePdf: PdfWrite,
): Effect.Effect<PictureLookResult, BlobStoreFailure> {
  const missing = pictureNotLooked(PICTURE_LOOK_REFUSAL.NO_PICTURE);

  if (!isPdfFile(file)) return looked(file, missing);

  return withBytes(file, missing, (bytes) =>
    bytes.byteLength > AGENT_BOUNDS.MAX_PDF_BYTES
      ? Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.PDF_TOO_LARGE))
      : writePdf({ attachmentId, bytes }),
  );
}

function unavailableOnFailure<R>(
  effect: Effect.Effect<PictureLookResult, StoreFailure | BlobStoreFailure, R>,
): Effect.Effect<PictureLookResult, never, R> {
  return effect.pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.UNAVAILABLE))),
  );
}

export function runLookAtPicture(
  description: DescriptionBinding,
  input: UnparsedWireValue,
  writePdf: PdfWrite,
): Effect.Effect<PictureLookResult, never, DatabaseServices> {
  const read = readInput(input);

  if (Result.isFailure(read))
    return Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.UNREADABLE));
  const named = descriptionAttachmentOf(read.success.address.trim());

  if (named === undefined || named.taskId !== description.taskId) {
    return Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.ELSEWHERE));
  }

  return unavailableOnFailure(
    readDescriptionAttachment(description.userId, description.taskId, named.attachmentId).pipe(
      Effect.flatMap(
        (file): Effect.Effect<PictureLookResult, BlobStoreFailure> =>
          Option.isNone(file)
            ? Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.NO_PICTURE))
            : lookedFile(file.value, named.attachmentId, writePdf),
      ),
    ),
  );
}

export function runLookAtThreadPicture(
  userId: string,
  named: InboxAttachmentRef,
): Effect.Effect<PictureLookResult, never, DatabaseServices> {
  const none = pictureNotLooked(PICTURE_LOOK_REFUSAL.NO_THREAD_PICTURE);

  return unavailableOnFailure(
    Effect.flatMap(memberDb(userId), (db) =>
      readInboxAttachment(db, named.itemId, named.attachmentId),
    ).pipe(
      Effect.flatMap(
        (file): Effect.Effect<PictureLookResult, BlobStoreFailure> =>
          Option.isSome(file) && isPictureMediaType(file.value.contentType)
            ? looked(file.value, none)
            : Effect.succeed(none),
      ),
    ),
  );
}

const LookedSchema = Schema.Struct({ status: Schema.Literal(PICTURE_LOOK_STATUS.LOOKED) });

const isLookedStatus = Schema.is(LookedSchema);

const isLooked = Schema.is(
  Schema.Struct({ ...LookedSchema.fields, mediaType: pictureTypeSchema, image: Schema.String }),
);

export function lookNamedOnly(output: UnparsedWireValue): UnparsedWireValue {
  return isLookedStatus(output) && !isLooked(output)
    ? unparsedWire(pictureNotLooked(PICTURE_LOOK_REFUSAL.VIDEO))
    : output;
}
