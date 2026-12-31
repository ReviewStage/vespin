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
import { message, thread } from "@repo/database/schemas/message";
import {
  attachmentSync,
  commentThreadReadSync,
  descriptionCommentReactionSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
} from "@repo/database/sync/tables";
import type { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ENTRY,
  type DescriptionCommentActor,
  type DescriptionCommentEntryKind,
  type DescriptionCommentScope,
  type DescriptionCommentStatus,
} from "@repo/features/description-comment-wire";
import { and, eq, or, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { columnAs, liveRowsStatement, type Orderable, outerJoined } from "../live-read-binding.js";

type CommentParts = (typeof TASK_COMMENTS_READ)["parts"];

const THREAD_COLUMNS = {
  ordered: false,
  columns: {
    id: thread.id,
    scope: columnAs<DescriptionCommentScope>(thread.scope),
    quote: columnAs<string>(thread.quote),
    anchorFrom: thread.anchorFrom,
    anchorTo: thread.anchorTo,
    section: columnAs<string>(thread.section),
    pageId: thread.pageId,
    pageVersion: thread.pageVersion,
    pageElement: thread.pageElement,
    mediaId: thread.mediaId,
    mediaRegion: thread.mediaRegion,
    mediaTimestampMs: thread.mediaTimestampMs,
    status: columnAs<DescriptionCommentStatus>(thread.status),
    revision: columnAs<number>(thread.revision),
    markedUnread: READER_MARKED_UNREAD,
  },
  instants: {
    createdAt: thread.createdAt,
    updatedAt: columnAs<Date>(thread.updatedAt),
    readThrough: READER_READ_THROUGH,
  },
} as const;

const ENTRY_COLUMNS = {
  ordered: false,
  columns: {
    id: message.id,
    threadId: message.threadId,
    seq: sql<number>`${message.seq}::int`,
    kind: columnAs<DescriptionCommentEntryKind>(message.entryKind),
    actor: columnAs<DescriptionCommentActor>(message.authorKind),
    userId: message.authorUserId,
    userName: outerJoined(user.name),
    agentId: message.authorAgentId,
    words: message.text,
    askedActor: message.askedActor,
    askedAgentId: message.askedAgentId,
    reactions: COMMENT_REACTIONS,
  },
  instants: { createdAt: message.createdAt, editedAt: message.editedAt },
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
    .from(thread)
    .leftJoin(commentThreadRead, readerMarkOn(userId));
}

function entryRows(
  selection: LiveSelection<(typeof ENTRY_COLUMNS)["columns"], (typeof ENTRY_COLUMNS)["instants"]>,
) {
  return queryBuilder
    .select(selection)
    .from(message)
    .innerJoin(thread, eq(thread.id, message.threadId))
    .leftJoin(user, eq(user.id, message.authorUserId));
}

function fileRows(selection: LiveSelection<(typeof FILE_COLUMNS)["columns"], object>) {
  return queryBuilder
    .select(selection)
    .from(attachment)
    .innerJoin(
      message,
      and(
        eq(message.id, attachment.descriptionCommentId),
        eq(message.entryKind, DESCRIPTION_COMMENT_ENTRY.COMMENT),
      ),
    )
    .innerJoin(thread, eq(thread.id, message.threadId));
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
    or(liveKeysIn(attachment.id, keys.files), liveKeysIn(message.id, keys.entries)) ?? sql`false`
  );
}
