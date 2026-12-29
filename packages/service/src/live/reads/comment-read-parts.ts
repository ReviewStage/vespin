import { type LiveSelection, liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import {
  READER_MARKED_UNREAD,
  READER_READ_THROUGH,
  readerMarkOn,
} from "@repo/database/models/comment-thread-reads";
import { COMMENT_REACTIONS } from "@repo/database/models/comment-thread-rows";
import {
  attachment,
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { commentThreadRead } from "@repo/database/schemas/comment-thread-read";
import { descriptionCommentReaction } from "@repo/database/schemas/description-comment-reaction";
import {
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentReactionSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
} from "@repo/database/sync/tables";
import type { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { DESCRIPTION_COMMENT_ENTRY } from "@repo/features/description-comment-wire";
import { and, eq, or, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { liveRowsStatement, type Orderable, outerJoined } from "../live-read-binding.js";

type CommentParts = (typeof TASK_COMMENTS_READ)["parts"];

const THREAD_COLUMNS = {
  ordered: false,
  columns: {
    id: descriptionCommentThread.id,
    scope: descriptionCommentThread.scope,
    quote: descriptionCommentThread.quote,
    anchorFrom: descriptionCommentThread.anchorFrom,
    anchorTo: descriptionCommentThread.anchorTo,
    section: descriptionCommentThread.section,
    pageId: descriptionCommentThread.pageId,
    pageVersion: descriptionCommentThread.pageVersion,
    pageElement: descriptionCommentThread.pageElement,
    mediaId: descriptionCommentThread.mediaId,
    mediaRegion: descriptionCommentThread.mediaRegion,
    mediaTimestampMs: descriptionCommentThread.mediaTimestampMs,
    status: descriptionCommentThread.status,
    revision: descriptionCommentThread.revision,
    markedUnread: READER_MARKED_UNREAD,
  },
  instants: {
    createdAt: descriptionCommentThread.createdAt,
    updatedAt: descriptionCommentThread.updatedAt,
    readThrough: READER_READ_THROUGH,
  },
} as const;

const ENTRY_COLUMNS = {
  ordered: false,
  columns: {
    id: descriptionComment.id,
    threadId: descriptionComment.threadId,
    seq: descriptionComment.seq,
    kind: descriptionComment.kind,
    actor: descriptionComment.actor,
    userId: descriptionComment.userId,
    userName: outerJoined(user.name),
    agentId: descriptionComment.agentId,
    words: descriptionComment.words,
    askedActor: descriptionComment.askedActor,
    askedAgentId: descriptionComment.askedAgentId,
    reactions: COMMENT_REACTIONS,
  },
  instants: { createdAt: descriptionComment.createdAt, editedAt: descriptionComment.editedAt },
} as const;

const FILE_COLUMNS = {
  ordered: false,
  columns: {
    attachmentId: attachment.id,
    entryId: sql<string>`${attachment.descriptionCommentId}`,
    name: sql<string>`${attachment.name}`,
    mediaType: attachment.contentType,
    position: attachment.position,
  },
} as const;

function threadRows(
  selection: LiveSelection<(typeof THREAD_COLUMNS)["columns"], (typeof THREAD_COLUMNS)["instants"]>,
  userId: string,
) {
  return queryBuilder
    .select(selection)
    .from(descriptionCommentThread)
    .leftJoin(commentThreadRead, readerMarkOn(userId));
}

function entryRows(
  selection: LiveSelection<(typeof ENTRY_COLUMNS)["columns"], (typeof ENTRY_COLUMNS)["instants"]>,
) {
  return queryBuilder
    .select(selection)
    .from(descriptionComment)
    .innerJoin(
      descriptionCommentThread,
      eq(descriptionCommentThread.id, descriptionComment.threadId),
    )
    .leftJoin(user, eq(user.id, descriptionComment.userId));
}

function fileRows(selection: LiveSelection<(typeof FILE_COLUMNS)["columns"], object>) {
  return queryBuilder
    .select(selection)
    .from(attachment)
    .innerJoin(
      descriptionComment,
      and(
        eq(descriptionComment.id, attachment.descriptionCommentId),
        eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.COMMENT),
      ),
    )
    .innerJoin(
      descriptionCommentThread,
      eq(descriptionCommentThread.id, descriptionComment.threadId),
    );
}

export function commentThreadsStatement(
  part: CommentParts["threads"],
  userId: string,
  finish: (rows: ReturnType<typeof threadRows>) => Orderable,
) {
  return liveRowsStatement(part, THREAD_COLUMNS, (selection) =>
    finish(threadRows(selection, userId)),
  );
}

export function commentEntriesStatement(
  part: CommentParts["entries"],
  finish: (rows: ReturnType<typeof entryRows>) => Orderable,
) {
  return liveRowsStatement(part, ENTRY_COLUMNS, (selection) => finish(entryRows(selection)));
}

export function commentFilesStatement(
  part: CommentParts["files"],
  finish: (rows: ReturnType<typeof fileRows>) => Orderable,
) {
  return liveRowsStatement(part, FILE_COLUMNS, (selection) => finish(fileRows(selection)));
}

export function movedCommentKeys(moved: SyncMoved) {
  return {
    threads: [
      ...moved.keys(descriptionCommentThreadSync, descriptionCommentThread.id),
      ...moved.keys(commentThreadReadSync, commentThreadRead.threadId),
    ],
    entries: [
      ...moved.keys(descriptionCommentSync, descriptionComment.id),
      ...moved.keys(descriptionCommentReactionSync, descriptionCommentReaction.commentId),
    ],
    files: moved.keys(attachmentSync, attachment.id),
  };
}

export function movedCommentFiles(keys: ReturnType<typeof movedCommentKeys>): SQL {
  return (
    or(liveKeysIn(attachment.id, keys.files), liveKeysIn(descriptionComment.id, keys.entries)) ??
    sql`false`
  );
}
