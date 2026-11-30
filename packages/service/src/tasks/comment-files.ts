/**
 * comment-files.ts -- the files a member's comments in a thread carry, read back from the store as the files a hand-over gives the agent, as a message's own files are given.
 *
 * A thread is handed over in words (`comment-ask.ts`), and the files its
 * member's comments carry, a picture of what a page comment is on among
 * them, go with those words as the line's attachments, so the agent sees
 * them as it sees a member's message's. Only the comments the hand-over
 * carries go: the member's own since the thread was last handed over, read
 * as the hand-over found the thread, before its own ask. They are held to
 * a message's bounds, the first comments' files first; one the store no
 * longer holds is left out, as a file deleted with its row is.
 */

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

/** The files of the member's own comments in a thread since it was last handed over, in the order written. */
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

/** One comment file as an attachment, its bytes read from where its row keeps them; none where it is gone. */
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
    // Note that a file the store cannot read now is left out, so the words still go.
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(Option.none<AgentAttachment>())),
  );
}

/**
 * The files the member's comments carry in the threads a hand-over sends,
 * as the agent is handed them: as many as a message carries, within its
 * bytes, the first threads' first.
 */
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
