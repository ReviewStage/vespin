import { posix } from "node:path";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { ATTACHMENT_BODY } from "@repo/database/models/attachment-body";
import {
  type PictureToKeep,
  readWorkspaceShownPicture,
} from "@repo/database/models/conversation-pictures";
import { isVideoType, MEDIA_EXTENSION } from "@repo/features/conversation-picture-wire";
import type { RecordingComparisonWire, RecordingMark } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES, MP4_TYPE } from "@repo/features/video-signature";
import { Effect, Option } from "effect";
import {
  agentAnswerReach,
  answerableTaskIds,
  holderRefusal,
  SIDE_USE,
  sharedAbroad,
} from "../agents/answer-reach.js";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { logStoreFailure } from "../http/store-failure.js";
import { attachmentBytes } from "../storage/attachment-bytes.js";
import {
  type AttachmentUploads,
  reserveAttachmentUpload,
  SANDBOX_UPLOAD_SECONDS,
} from "../storage/attachment-uploads.js";
import { BlobStore, type PresignedUpload } from "../storage/blob-store.js";

export interface BurnedVideo {
  readonly blobKey: string;
  readonly byteCount: number;
}

export interface ComparisonLabels {
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
}

export interface KeptMedia {
  readonly id: string;
  readonly picture: PictureToKeep;
  readonly comparison?: RecordingComparisonWire | undefined;
}

interface BurnRoute {
  readonly upload?: ((presigned: PresignedUpload) => PromiseLike<boolean>) | undefined;
  readonly render?: (() => PromiseLike<Uint8Array | null>) | undefined;
}

const storeBurnedVideo = (
  door: InboxSandboxDoor,
  warning: string,
  route: (sandbox: Awaited<ReturnType<InboxSandboxDoor>>) => BurnRoute,
): Effect.Effect<BurnedVideo | undefined, never, AttachmentUploads> =>
  Effect.gen(function* () {
    const sandbox = yield* Effect.tryPromise(() => door());
    const { upload, render } = route(sandbox);

    if (upload !== undefined) {
      const reserved = yield* reserveAttachmentUpload;
      const store = yield* BlobStore;

      const presigned = yield* store.presignPut(reserved.blobKey, {
        contentType: MP4_TYPE,
        maxBytes: MAX_MEDIA_FILE_BYTES,
        validForSeconds: SANDBOX_UPLOAD_SECONDS,
      });

      const uploaded = yield* Effect.tryPromise(() => upload(presigned));

      if (!uploaded) return undefined;
      const head = yield* store.head(reserved.blobKey);

      if (Option.isSome(head) && head.value.size > 0 && head.value.size <= MAX_MEDIA_FILE_BYTES) {
        return { blobKey: reserved.blobKey, byteCount: head.value.size };
      }

      return undefined;
    }

    if (render === undefined) return undefined;
    const burned = yield* Effect.tryPromise(() => render());

    if (burned === null || burned.byteLength === 0 || burned.byteLength > MAX_MEDIA_FILE_BYTES) {
      return undefined;
    }

    const reserved = yield* reserveAttachmentUpload;
    const store = yield* BlobStore;
    yield* store.put(reserved.blobKey, burned, MP4_TYPE);

    return { blobKey: reserved.blobKey, byteCount: burned.byteLength };
  }).pipe(
    Effect.tapError(() => Effect.logWarning(warning)),
    Effect.catch(() => Effect.succeed(undefined)),
  );

export const storeBurnedSlackVideo = (
  door: InboxSandboxDoor,
  path: string,
  marks: readonly RecordingMark[],
): Effect.Effect<BurnedVideo | undefined, never, AttachmentUploads> =>
  storeBurnedVideo(
    door,
    "A Slack recording's burned-in MP4 was not rendered; using fallback.",
    (sandbox) => {
      const resolved = posix.resolve(sandbox.checkout, path);
      const uploadBurned = sandbox.selfUpload?.uploadBurnedVideo;
      const renderBurned = sandbox.burnedVideo;

      return {
        upload:
          uploadBurned === undefined
            ? undefined
            : (presigned) => uploadBurned(resolved, marks, presigned),
        render:
          renderBurned === undefined ? undefined : () => renderBurned({ path: resolved, marks }),
      };
    },
  );

export const storeBurnedComparisonSlackVideo = (
  door: InboxSandboxDoor,
  options: {
    readonly beforePath: string;
    readonly afterPath: string;
    readonly beforeMarks: readonly RecordingMark[];
    readonly afterMarks: readonly RecordingMark[];
  } & ComparisonLabels,
): Effect.Effect<BurnedVideo | undefined, never, AttachmentUploads> =>
  storeBurnedVideo(
    door,
    "A Slack comparison recording's side-by-side MP4 was not rendered; using fallback.",
    (sandbox) => {
      const burnOptions = {
        beforePath: posix.resolve(sandbox.checkout, options.beforePath),
        afterPath: posix.resolve(sandbox.checkout, options.afterPath),
        beforeMarks: options.beforeMarks,
        afterMarks: options.afterMarks,
        beforeLabel: options.beforeLabel,
        afterLabel: options.afterLabel,
      };

      const uploadBurned = sandbox.selfUpload?.uploadBurnedComparisonVideo;
      const renderBurned = sandbox.burnedComparisonVideo;

      return {
        upload:
          uploadBurned === undefined
            ? undefined
            : (presigned) => uploadBurned(burnOptions, presigned),
        render: renderBurned === undefined ? undefined : () => renderBurned(burnOptions),
      };
    },
  );

const readShownMedia = (agent: Agent, id: string) =>
  Effect.gen(function* () {
    const reader = { userId: agent.userId, organizationId: agent.organizationId };
    const found = yield* readWorkspaceShownPicture(reader, id);

    if (Option.isNone(found)) return Option.none();
    const { picture, taskId, agentId, comparison } = found.value;
    const media: KeptMedia = { id, picture, comparison };
    const reach = sharedAbroad(agentAnswerReach(agent));

    if (taskId === agent.taskId && taskId !== null) return Option.some({ media, shared: true });

    if (taskId !== null) {
      const reached = yield* answerableTaskIds(reach, agent.userId, [taskId]);

      return Option.some({ media, shared: reached.has(taskId) });
    }

    const held = { taskId, agentId };
    const hidden = yield* holderRefusal(reach, agent.userId, held, SIDE_USE.READ, "hidden");

    return Option.some({ media, shared: hidden === undefined });
  });

export const readSharedKeptMedia = (
  agent: Agent,
  id: string,
): Effect.Effect<Option.Option<KeptMedia>, StoreFailure, DatabaseServices> =>
  Effect.map(readShownMedia(agent, id), (found) =>
    Option.isSome(found) && found.value.shared ? Option.some(found.value.media) : Option.none(),
  );

export const keptFromSlack = (
  agent: Agent,
  id: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> =>
  Effect.map(readShownMedia(agent, id), (found) => Option.isSome(found) && !found.value.shared);

export function keptMediaName(media: KeptMedia): string {
  return `${media.id}.${MEDIA_EXTENSION[media.picture.contentType]}`;
}

const keptInSandbox = (door: InboxSandboxDoor, media: KeptMedia) =>
  Effect.gen(function* () {
    const bytes = yield* attachmentBytes({
      kind: ATTACHMENT_BODY.STORED,
      blobKey: media.picture.stored.blobKey,
    });

    if (Option.isNone(bytes)) return undefined;
    const sandbox = yield* Effect.tryPromise(() => door());
    const write = sandbox.writeFile;

    if (write === undefined) return undefined;
    const name = keptMediaName(media);

    return yield* Effect.tryPromise(() => write({ name, contents: bytes.value }));
  }).pipe(
    Effect.tapError(() =>
      Effect.logWarning(
        "A kept recording was not written into the sandbox to burn; using fallback.",
      ),
    ),
    Effect.catch(() => Effect.succeed(undefined)),
  );

export const burnedKeptRecording = (
  door: InboxSandboxDoor,
  after: KeptMedia,
  before: KeptMedia | undefined,
  labels: ComparisonLabels,
): Effect.Effect<BurnedVideo | undefined, never, AttachmentUploads> =>
  Effect.gen(function* () {
    if (!isVideoType(after.picture.contentType)) return undefined;
    const afterMarks = after.picture.marks ?? [];

    if (before === undefined || !isVideoType(before.picture.contentType)) {
      if (afterMarks.length === 0) return undefined;
      const path = yield* keptInSandbox(door, after);

      return path === undefined ? undefined : yield* storeBurnedSlackVideo(door, path, afterMarks);
    }

    const beforePath = yield* keptInSandbox(door, before);
    const afterPath = yield* keptInSandbox(door, after);

    if (beforePath === undefined || afterPath === undefined) return undefined;
    const stored = after.comparison?.beforeId === before.id ? after.comparison : undefined;

    return yield* storeBurnedComparisonSlackVideo(door, {
      beforePath,
      afterPath,
      beforeMarks: before.picture.marks ?? stored?.beforeMarks ?? [],
      afterMarks,
      beforeLabel: labels.beforeLabel ?? stored?.beforeLabel,
      afterLabel: labels.afterLabel ?? stored?.afterLabel,
    });
  });

export const burnedKeptMedia = (
  door: InboxSandboxDoor,
  agent: Agent,
  media: KeptMedia,
): Effect.Effect<BurnedVideo | undefined, never, AttachmentUploads | DatabaseServices> =>
  Effect.gen(function* () {
    const beforeId = media.comparison?.beforeId;

    const before =
      beforeId === undefined
        ? undefined
        : Option.getOrUndefined(
            yield* readSharedKeptMedia(agent, beforeId).pipe(
              Effect.tapError(logStoreFailure),
              Effect.orElseSucceed(() => Option.none<KeptMedia>()),
            ),
          );

    return yield* burnedKeptRecording(door, media, before, {});
  });
