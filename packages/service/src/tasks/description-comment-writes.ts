import type { DatabaseServices } from "@repo/database/core/query";
import type { DescriptionCommentWriterRef } from "@repo/database/models/comment-thread-rows";
import type {
  DescriptionCommentOutcome,
  StoredCommentFile,
} from "@repo/database/models/comment-thread-writes";
import { actOnCommentThread as actOnThreadStored } from "@repo/database/models/comment-threads";
import {
  actOnDescriptionCommentThread as actStored,
  startDescriptionCommentThread as startStored,
} from "@repo/database/models/description-comments";
import { startMediaCommentThread as startMediaStored } from "@repo/database/models/media-comments";
import { startPageCommentThread as startPageStored } from "@repo/database/models/page-comments";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { AgentAttachment } from "@repo/features/agent-wire";
import type {
  DescriptionCommentActionRequest,
  DescriptionCommentAskRequest,
  DescriptionCommentMediaStart,
  DescriptionCommentPageStart,
  DescriptionCommentStart,
} from "@repo/features/description-comment-wire";
import { Effect } from "effect";
import {
  type AttachmentUploads,
  putAttachment,
  withAttachmentUploads,
} from "../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";

type CommentWriteEffect = Effect.Effect<
  DescriptionCommentOutcome,
  TaskStoreFailure | BlobStoreFailure,
  DatabaseServices
>;

function storedFiles(
  files: readonly AgentAttachment[],
): Effect.Effect<readonly StoredCommentFile[], BlobStoreFailure, AttachmentUploads> {
  return Effect.forEach(files, (file) =>
    Effect.map(
      putAttachment(new Uint8Array(Buffer.from(file.data, "base64")), file.mediaType),
      (stored) => ({ name: file.name, mediaType: file.mediaType, stored }),
    ),
  );
}

function withStoredFiles<Request extends object>(
  request: Request,
  attachments: readonly AgentAttachment[] | undefined,
) {
  return Effect.map(storedFiles(attachments ?? []), (stored) => ({
    ...request,
    attachments: stored,
  }));
}

export function startDescriptionCommentThread(
  writer: DescriptionCommentWriterRef,
  taskId: string,
  request: DescriptionCommentStart,
): CommentWriteEffect {
  return withAttachmentUploads(
    Effect.flatMap(withStoredFiles(request, request.attachments), (stored) =>
      startStored(writer, taskId, stored),
    ),
  );
}

export function actOnDescriptionCommentThread(
  writer: DescriptionCommentWriterRef,
  taskId: string,
  threadId: string,
  request: DescriptionCommentActionRequest | DescriptionCommentAskRequest,
): CommentWriteEffect {
  return withAttachmentUploads(
    Effect.flatMap(
      withStoredFiles(request, "attachments" in request ? request.attachments : undefined),
      (stored) => actStored(writer, taskId, threadId, stored),
    ),
  );
}

export function startMediaCommentThread(
  writer: DescriptionCommentWriterRef,
  request: DescriptionCommentMediaStart,
): CommentWriteEffect {
  return withAttachmentUploads(
    Effect.flatMap(withStoredFiles(request, request.attachments), (stored) =>
      startMediaStored(writer, stored),
    ),
  );
}

export function actOnCommentThread(
  writer: DescriptionCommentWriterRef,
  threadId: string,
  request: DescriptionCommentActionRequest | DescriptionCommentAskRequest,
): CommentWriteEffect {
  return withAttachmentUploads(
    Effect.flatMap(
      withStoredFiles(request, "attachments" in request ? request.attachments : undefined),
      (stored) => actOnThreadStored(writer, threadId, stored),
    ),
  );
}

export function startPageCommentThread(
  writer: DescriptionCommentWriterRef,
  request: DescriptionCommentPageStart,
): CommentWriteEffect {
  return withAttachmentUploads(
    Effect.flatMap(withStoredFiles(request, request.attachments), (stored) =>
      startPageStored(writer, stored),
    ),
  );
}
