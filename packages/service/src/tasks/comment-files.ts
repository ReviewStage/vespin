import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { AttachmentBody } from "@repo/database/models/attachment-body";
import {
  type CommentThreadHome,
  readCommentThreadFile,
} from "@repo/database/models/comment-threads";
import { readCommentedPicture } from "@repo/database/models/media-comments";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  type AgentAttachmentType,
  agentAttachmentTypeOf,
  base64Bytes,
} from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ENTRY,
  type DescriptionCommentFile,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { attachmentBytes } from "../storage/attachment-bytes.js";

const HANDED_PICTURE_TYPES: ReadonlySet<AgentAttachmentType> = new Set([
  AGENT_ATTACHMENT_TYPE.PNG,
  AGENT_ATTACHMENT_TYPE.JPEG,
  AGENT_ATTACHMENT_TYPE.WEBP,
  AGENT_ATTACHMENT_TYPE.GIF,
]);

function heldFilesOf(
  thread: DescriptionCommentThread,
  userId: string,
): readonly DescriptionCommentFile[] {
  const since = thread.entries.findLastIndex(
    (entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.ASKED,
  );

  return thread.entries
    .slice(since + 1)
    .flatMap((entry) =>
      entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT && entry.writer.by?.userId === userId
        ? (entry.files ?? [])
        : [],
    );
}

function handedFile(
  name: string,
  mediaType: AgentAttachmentType,
  body: AttachmentBody,
): Effect.Effect<Option.Option<AgentAttachment>, never> {
  return Effect.map(attachmentBytes(body), (bytes) =>
    Option.map(
      bytes,
      (read): AgentAttachment => ({
        name,
        mediaType,
        data: Buffer.from(read).toString("base64"),
      }),
    ),
  ).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(Option.none<AgentAttachment>())),
  );
}

function attachmentOf(
  userId: string,
  home: CommentThreadHome,
  file: DescriptionCommentFile,
  room: number,
) {
  return Effect.gen(function* () {
    const found = yield* readCommentThreadFile(
      yield* memberDb(userId),
      file.attachmentId,
      home.workspaceId,
    );

    if (Option.isNone(found)) return Option.none<AgentAttachment>();

    const read = yield* handedFile(
      file.name,
      agentAttachmentTypeOf(found.value.contentType),
      found.value.body,
    );

    return Option.filter(read, (handed) => base64Bytes(handed.data) <= room);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(Option.none<AgentAttachment>())),
  );
}

const PICTURE_NAME = "picture";

function pictureLabel(threads: readonly DescriptionCommentThread[], id: string): string {
  const named = threads.find((thread) => thread.media?.id === id && thread.quote !== "");

  return named?.quote ?? PICTURE_NAME;
}

function pictureOf(
  userId: string,
  home: CommentThreadHome,
  id: string,
  label: string,
  room: number,
) {
  return Effect.gen(function* () {
    const found = yield* readCommentedPicture(yield* memberDb(userId), id, home.workspaceId);

    if (Option.isNone(found)) return Option.none<AgentAttachment>();
    const mediaType = agentAttachmentTypeOf(found.value.contentType);

    if (
      !HANDED_PICTURE_TYPES.has(mediaType) ||
      found.value.byteCount > Math.min(AGENT_BOUNDS.MAX_IMAGE_BYTES, room)
    ) {
      return Option.none<AgentAttachment>();
    }

    return yield* handedFile(found.value.name ?? label, mediaType, found.value.body);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(Option.none<AgentAttachment>())),
  );
}

export const memberCommentFiles = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  home: CommentThreadHome,
  threads: readonly DescriptionCommentThread[],
): Effect.fn.Return<readonly AgentAttachment[], never, DatabaseServices> {
  const pictured = [...new Set(threads.flatMap((thread) => thread.media?.id ?? []))];
  const named = threads.flatMap((thread) => heldFilesOf(thread, userId));

  const wanted = [
    ...pictured.map(
      (id) => (room: number) => pictureOf(userId, home, id, pictureLabel(threads, id), room),
    ),
    ...named.map((file) => (room: number) => attachmentOf(userId, home, file, room)),
  ];

  const files: AgentAttachment[] = [];
  let room = AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES;

  for (const read of wanted) {
    if (files.length === AGENT_BOUNDS.MAX_ATTACHMENTS || room <= 0) break;
    const file = yield* read(room);

    if (Option.isNone(file)) continue;
    room -= base64Bytes(file.value.data);
    files.push(file.value);
  }

  return files;
});
