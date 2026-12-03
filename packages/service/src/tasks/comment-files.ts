import type { DatabaseServices } from "@repo/database/core/query";
import { readDescriptionCommentFile } from "@repo/database/models/description-comments";
import {
  AGENT_BOUNDS,
  type AgentAttachment,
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

function attachmentOf(userId: string, taskId: string, file: DescriptionCommentFile) {
  return Effect.gen(function* () {
    const found = yield* readDescriptionCommentFile(userId, taskId, file.attachmentId);

    if (Option.isNone(found)) return Option.none<AgentAttachment>();
    const bytes = yield* attachmentBytes(found.value.body);

    return Option.map(
      bytes,
      (read): AgentAttachment => ({
        name: file.name,
        mediaType: agentAttachmentTypeOf(found.value.contentType),
        data: Buffer.from(read).toString("base64"),
      }),
    );
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(Option.none<AgentAttachment>())),
  );
}

export const memberCommentFiles = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  taskId: string,
  threads: readonly DescriptionCommentThread[],
): Effect.fn.Return<readonly AgentAttachment[], never, DatabaseServices> {
  const named = threads
    .flatMap((thread) => heldFilesOf(thread, userId))
    .slice(0, AGENT_BOUNDS.MAX_ATTACHMENTS);

  const read = yield* Effect.forEach(named, (file) => attachmentOf(userId, taskId, file));
  const files: AgentAttachment[] = [];
  let bytes = 0;

  for (const file of read) {
    if (Option.isNone(file)) continue;
    bytes += base64Bytes(file.value.data);

    if (bytes > AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES) break;
    files.push(file.value);
  }

  return files;
});
