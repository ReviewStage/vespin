import type { StoredAttachment } from "@repo/database/models/attachment-body";
import type { PictureToKeep } from "@repo/database/models/conversation-pictures";
import { keepConversationPictures } from "@repo/database/models/conversation-pictures";
import type { ConversationTarget } from "@repo/database/models/writer";
import { asPictureList } from "@repo/features/agent-pictures-model";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import {
  CONVERSATION_PICTURE_BOUNDS,
  type ConversationMediaType,
  isPlayedType,
  isVideoType,
  type KeptPicture,
} from "@repo/features/conversation-picture-wire";
import { githubRepositoryFullNameSchema } from "@repo/features/github-repositories-wire";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import type { ManagerChatAttachment } from "@repo/features/manager-chat-live";
import { measuredMedia, sniffMediaType } from "@repo/features/media-signature";
import { recordingComparisonLabelSchema } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, type WireRecord } from "../../core.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { type AttachmentUploads, withAttachmentUploads } from "../../storage/attachment-uploads.js";
import { type BlobStoreFailure, isBlobStoreUnconfigured } from "../../storage/blob-store.js";
import type { CheckoutServices } from "./checkout.js";
import {
  type InboxSandboxDoor,
  retypedStored,
  type SandboxImageRefusals,
  type StoredSandboxImage,
  storeHeldMedia,
  storePhoneCopy,
  storeSandboxImage,
} from "./inbox-image.js";
import {
  ASSETS_BRANCH,
  type RepositoryReach,
  type RepositoryReachDoor,
  readRepositoryMedia,
  repositoryFileLabel,
} from "./repository-media.js";

const SHOW_MEDIA_REFUSAL = {
  UNREADABLE: `Not shown: give images as a list of 1 to ${CONVERSATION_PICTURE_BOUNDS.MAX_PER_CALL} items, each a path in your sandbox and a caption of one line of at most ${INBOX_BOUNDS.MAX_ALT_CHARS} characters.`,
  NO_FILE: "Not shown: no such file in your sandbox:",
  NOT_IMAGE:
    "Not shown: that file is not a PNG, JPEG, or WebP image whose header states its size, a WebM or H.264 MP4 video whose video track states its size, or a WAV, MP3, M4A, AAC, or Ogg sound clip:",
  TOO_LARGE: `Not shown: a picture is kept up to ${INBOX_BOUNDS.MAX_IMAGE_BYTES / 1_000_000} MB, and a video or a sound clip up to ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB. Take a picture smaller, such as the viewport only, or as a JPEG; record a video or a sound clip shorter or smaller, such as a clip as an M4A or an MP3; and show it again:`,
  UNREADABLE_FILE: "Not shown: that file could not be read from your sandbox:",
  NOT_VIDEO_PAIR: "Not shown: before_path pairs only WebM or MP4 recordings:",
  UNAVAILABLE: "Not shown: the files could not be kept just now. The call may be made again.",
  UNCONFIGURED:
    "Not shown: file storage is not configured on this server, so no file can be shown. Do not retry; say in plain text what the files show.",
} as const;

const SHOW_MEDIA_INPUT = Schema.Struct({
  images: describeWire(
    Schema.Array(
      Schema.Struct({
        path: describeWire(
          Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_PATH_CHARS)),
          "The file in your sandbox, relative to the checkout or absolute, or its path in repository where given.",
        ),
        caption: describeWire(
          Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_ALT_CHARS)),
          "What it shows or holds, in one line, for a reader who cannot see or hear it.",
        ),
        before_path: Schema.optionalKey(
          describeWire(
            Schema.String.check(
              Schema.isNonEmpty(),
              Schema.isMaxLength(INBOX_BOUNDS.MAX_PATH_CHARS),
            ),
            "A before recording, to play beside `path`, the after recording.",
          ),
        ),
        before_label: Schema.optionalKey(recordingComparisonLabelSchema),
        after_label: Schema.optionalKey(recordingComparisonLabelSchema),
        repository: Schema.optionalKey(
          describeWire(
            githubRepositoryFullNameSchema,
            `The owner/name of a repository to read the paths from through GitHub, such as files already on its \`${ASSETS_BRANCH}\` branch; never fetch that branch yourself.`,
          ),
        ),
        ref: Schema.optionalKey(
          describeWire(
            Schema.String.check(
              Schema.isNonEmpty(),
              Schema.isMaxLength(AGENT_BOUNDS.MAX_BRANCH_CHARS),
            ),
            `The branch, tag, or commit of repository; \`${ASSETS_BRANCH}\` where left out.`,
          ),
        ),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(CONVERSATION_PICTURE_BOUNDS.MAX_PER_CALL)),
    "The files, in the order they are read, shown as one set.",
  ),
});

export const SHOW_MEDIA_TOOL = {
  name: AGENT_TOOL.SHOW_MEDIA,
  description:
    "Show the developer pictures, recordings, and sound clips in your transcript, the one way to: a " +
    "Markdown image in your reply shows nothing. Show pictures after a change to anything they can see, " +
    "taken with the installed `playwright screenshot <url> <file>`, and a flow as a WebM recording, such as " +
    "Playwright's `page.screencast.start({ path })` once the page has drawn. Pictures that belong together, " +
    "such as before and after, go in one call. " +
    `A picture is a PNG, JPEG, or WebP of at most ${INBOX_BOUNDS.MAX_IMAGE_BYTES / 1_000_000} MB, and a recording (WebM, MP4) or sound clip (WAV, MP3, M4A, AAC, Ogg) at most ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB. ` +
    "Never show a secret. " +
    `It answers each file's id, which ${AGENT_TOOL.POST_THREAD}, yours or another agent's, draws in place of a path.`,
  inputSchema: SHOW_MEDIA_INPUT,
} as const;

const MANAGER_SHOW_MEDIA_TOOL = {
  name: AGENT_TOOL.SHOW_MEDIA,
  description:
    "Keep pictures, recordings, and sound clips from your sandbox and answer each file's id; it posts nothing to your chat. " +
    `Draw an id in ${AGENT_TOOL.SEND_TO_USER}'s words, or hand a still picture's id to an agent by ${AGENT_TOOL.MESSAGE_AGENT}'s images, which take no recording or sound clip. ` +
    `${AGENT_TOOL.SEND_TO_USER}'s words and ask option media draw a sandbox path themselves, so call this only for an id: a before and after recording pair, given as before_path, a picture to hand an agent, or a file already in a repository of your workspace, such as one on its \`${ASSETS_BRANCH}\` branch, by its repository and path, read through GitHub without fetching it. ` +
    `Each is a PNG, JPEG, or WebP of at most ${INBOX_BOUNDS.MAX_IMAGE_BYTES / 1_000_000} MB, or a WebM or MP4 video or a WAV, MP3, M4A, AAC, or Ogg sound clip of at most ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB.`,
  inputSchema: SHOW_MEDIA_INPUT,
} as const;

export function showMediaToolOf(manager: boolean) {
  return manager ? MANAGER_SHOW_MEDIA_TOOL : SHOW_MEDIA_TOOL;
}

function showMediaRejected(reason: string): WireRecord {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

export interface ShowMediaBinding {
  readonly target: ConversationTarget;
  readonly sandbox: InboxSandboxDoor;
  readonly repositories: RepositoryReachDoor;
}

const SHOW_MEDIA_FILE_REFUSALS: SandboxImageRefusals = {
  NO_FILE: SHOW_MEDIA_REFUSAL.NO_FILE,
  NOT_IMAGE: SHOW_MEDIA_REFUSAL.NOT_IMAGE,
  TOO_LARGE: SHOW_MEDIA_REFUSAL.TOO_LARGE,
  UNREADABLE: SHOW_MEDIA_REFUSAL.UNREADABLE_FILE,
};

export interface StoredSandboxMedia {
  readonly stored: StoredAttachment;
  readonly picture: PictureToKeep | undefined;
}

const mediaBytesOf = (type: ConversationMediaType) =>
  isPlayedType(type) ? MAX_MEDIA_FILE_BYTES : INBOX_BOUNDS.MAX_IMAGE_BYTES;

type PhoneCopyOf = (
  contentType: Parameters<typeof storePhoneCopy>[2],
  reserved: Parameters<typeof storePhoneCopy>[3],
) => ReturnType<typeof storePhoneCopy>;

function keptMedia(
  file: StoredSandboxImage<ConversationMediaType>,
  label: string,
  refusals: Pick<SandboxImageRefusals, "TOO_LARGE">,
  phoneCopy: PhoneCopyOf | undefined,
): Effect.Effect<Result.Result<StoredSandboxMedia, string>, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    if (file.landed.byteCount > mediaBytesOf(file.contentType)) {
      return Result.fail(`${refusals.TOO_LARGE} ${label}`);
    }

    const measured = measuredMedia(file.landed.sample, file.contentType);

    if (measured === undefined) return Result.succeed({ stored: file.stored, picture: undefined });
    const kept = yield* retypedStored(file, measured.contentType);

    const phone =
      phoneCopy === undefined ? undefined : yield* phoneCopy(measured.contentType, kept.reserved);

    const stored = phone === undefined ? kept.stored : { ...kept.stored, phone };

    return Result.succeed({
      stored,
      picture: { stored, sha256: file.landed.sha256, ...measured },
    });
  });
}

export function storeSandboxMediaFile(
  sandbox: InboxSandboxDoor,
  path: string,
  refusals: SandboxImageRefusals,
): Effect.Effect<Result.Result<StoredSandboxMedia, string>, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const read = yield* storeSandboxImage(sandbox, path, {
      maxBytes: MAX_MEDIA_FILE_BYTES,
      maxBytesOf: mediaBytesOf,
      sniff: sniffMediaType,
      refusals,
    });

    if (Result.isFailure(read)) return Result.fail(read.failure);

    return yield* keptMedia(read.success, path, refusals, (contentType, reserved) =>
      storePhoneCopy(sandbox, path, contentType, reserved),
    );
  });
}

interface RepositorySource {
  readonly reach: RepositoryReach;
  readonly ref: string;
}

function storeRepositoryMediaFile(
  source: RepositorySource,
  path: string,
): Effect.Effect<Result.Result<StoredSandboxMedia, string>, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const read = yield* readRepositoryMedia(source.reach, source.ref, path, {
      maxBytes: MAX_MEDIA_FILE_BYTES,
      sniff: sniffMediaType,
      refusals: SHOW_MEDIA_REFUSAL,
    });

    if (Result.isFailure(read)) return Result.fail(read.failure);
    const held = yield* storeHeldMedia(read.success.bytes, read.success.contentType);
    const label = repositoryFileLabel(source.reach, source.ref, path);

    return yield* keptMedia(held, label, SHOW_MEDIA_REFUSAL, undefined);
  });
}

function storePicture(
  binding: ShowMediaBinding,
  source: RepositorySource | undefined,
  path: string,
): Effect.Effect<Result.Result<PictureToKeep, string>, BlobStoreFailure, AttachmentUploads> {
  const stored =
    source === undefined
      ? storeSandboxMediaFile(binding.sandbox, path, SHOW_MEDIA_FILE_REFUSALS)
      : storeRepositoryMediaFile(source, path);

  return Effect.map(
    stored,
    Result.flatMap(({ picture }) =>
      picture === undefined
        ? Result.fail(`${SHOW_MEDIA_REFUSAL.NOT_IMAGE} ${path}`)
        : Result.succeed(picture),
    ),
  );
}

export function chatAttachmentOf(
  kept: KeptPicture,
  caption: string | undefined,
): ManagerChatAttachment {
  const { id, mediaType, width, height, byteCount, marks, comparison } = kept;

  const picture = {
    id,
    mediaType,
    width,
    height,
    byteCount,
    ...(marks === undefined ? undefined : { marks }),
    ...(comparison === undefined ? undefined : { comparison }),
  };

  return caption === undefined ? picture : { ...picture, caption };
}

export function runShowMedia(
  binding: ShowMediaBinding,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, CheckoutServices> {
  return Effect.gen(function* () {
    const read = readEither(SHOW_MEDIA_INPUT)(asPictureList(input));

    if (Result.isFailure(read)) return showMediaRejected(SHOW_MEDIA_REFUSAL.UNREADABLE);
    const reached = new Map<string, Result.Result<RepositoryReach, string>>();

    const sourceOf = Effect.fnUntraced(function* (repository: string | undefined, ref: string) {
      if (repository === undefined) return Result.succeed(undefined);
      const key = repository.toLowerCase();
      const reach = reached.get(key) ?? (yield* binding.repositories(repository));
      reached.set(key, reach);

      return Result.map(reach, (each): RepositorySource => ({ reach: each, ref }));
    });

    const primaryPictures: PictureToKeep[] = [];

    const beforePictures: {
      readonly primaryIndex: number;
      readonly picture: PictureToKeep;
      readonly beforeLabel: string | undefined;
      readonly afterLabel: string | undefined;
    }[] = [];

    for (const [index, image] of read.success.images.entries()) {
      const source = yield* sourceOf(image.repository, image.ref ?? ASSETS_BRANCH);

      if (Result.isFailure(source)) return showMediaRejected(source.failure);
      const picture = yield* storePicture(binding, source.success, image.path);

      if (Result.isFailure(picture)) return showMediaRejected(picture.failure);
      primaryPictures.push(picture.success);

      if (image.before_path !== undefined) {
        if (!isVideoType(picture.success.contentType)) {
          return showMediaRejected(`${SHOW_MEDIA_REFUSAL.NOT_VIDEO_PAIR} ${image.path}`);
        }

        const beforePicture = yield* storePicture(binding, source.success, image.before_path);

        if (Result.isFailure(beforePicture)) return showMediaRejected(beforePicture.failure);

        if (!isVideoType(beforePicture.success.contentType)) {
          return showMediaRejected(`${SHOW_MEDIA_REFUSAL.NOT_VIDEO_PAIR} ${image.before_path}`);
        }

        beforePictures.push({
          primaryIndex: index,
          picture: beforePicture.success,
          beforeLabel: image.before_label,
          afterLabel: image.after_label,
        });
      }
    }

    const kept = yield* keepConversationPictures(binding.target, [
      ...primaryPictures,
      ...beforePictures.map((entry) => entry.picture),
    ]);

    if (Option.isNone(kept)) return showMediaRejected(SHOW_MEDIA_REFUSAL.UNAVAILABLE);

    const primaryKept = kept.value.slice(0, primaryPictures.length);
    const beforeKept = kept.value.slice(primaryPictures.length);

    const pairedPrimary: KeptPicture[] = primaryKept.map((each, index) => {
      const pairPos = beforePictures.findIndex((entry) => entry.primaryIndex === index);

      if (pairPos < 0) return each;
      const beforeEntry = beforePictures[pairPos];
      const before = beforeKept[pairPos];

      if (beforeEntry === undefined || before === undefined) return each;

      return {
        ...each,
        comparison: {
          beforeId: before.id,
          ...(beforeEntry.beforeLabel === undefined
            ? undefined
            : { beforeLabel: beforeEntry.beforeLabel }),
          ...(beforeEntry.afterLabel === undefined
            ? undefined
            : { afterLabel: beforeEntry.afterLabel }),
          ...(before.marks === undefined ? undefined : { beforeMarks: before.marks }),
        },
      };
    });

    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      pictures: [...pairedPrimary, ...beforeKept].map((each) => ({ ...each })),
    };
  }).pipe(
    withAttachmentUploads,
    Effect.tapError(logStoreFailure),
    Effect.catch((failure) =>
      Effect.succeed(
        showMediaRejected(
          isBlobStoreUnconfigured(failure)
            ? SHOW_MEDIA_REFUSAL.UNCONFIGURED
            : SHOW_MEDIA_REFUSAL.UNAVAILABLE,
        ),
      ),
    ),
  );
}
