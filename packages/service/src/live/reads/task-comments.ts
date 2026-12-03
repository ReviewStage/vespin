/**
 * task-comments.ts -- one subject of a task's comments, its description's own threads or one page's on every version, bound: its statements, the tables they read, the topics that wake it, and who it admits.
 *
 * The statements read what `readDescriptionCommentThreads` reads for one
 * subject: the threads, their entries with each member's name as their
 * account holds it now, and the files the comments carry without their
 * bytes, under the same account and rule of who may read the task, so a
 * task the account does not reach is no rows. They read no clock, as a
 * live read must (`live-statement.ts`).
 *
 * It is woken by a thread or an entry written, a file kept on a comment,
 * and the task itself, all of which name the task. Note that a writer's own
 * name, read beside each entry, wakes no comments, as the history's
 * editor's wakes no history: one shows at the hold's end.
 *
 * A reader past a sync id is answered the threads, entries, and files that
 * moved alone, each whole, and those deleted gone; a thread, an entry, or a
 * file of another subject, or a file on no comment, that moved is neither,
 * since the reader never held it (`withheld`). A writer's new name shows on
 * its next whole answer. It is answered whole where its admission to the
 * task moved: a membership, a GitHub token, or what GitHub answered one
 * naming the account (`whole`), or the task itself moved where the account
 * no longer reaches it (`lost`), as its access or repository moving does,
 * which no account names; a page's comments are admitted as its task's.
 */

import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readTaskHeader } from "@repo/database/models/task-store";
import { taskReachableBy, taskSeenBy } from "@repo/database/models/workspace-store";
import { attachment } from "@repo/database/schemas/attachment";
import { member, user } from "@repo/database/schemas/auth";
import {
  descriptionComment,
  descriptionCommentThread,
} from "@repo/database/schemas/description-comment";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  descriptionCommentSync,
  descriptionCommentThreadSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { DESCRIPTION_COMMENT_ENTRY } from "@repo/features/description-comment-wire";
import { and, eq, isNull, not, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";

/** The page a comments read binds where its query names none: the description's own threads. */
const DESCRIPTION_THREADS = "";

/** Which of the task's threads a read follows: the description's own where it names no page, or the page's it names. */
interface TaskCommentsSubject {
  readonly taskId: string;
  readonly pageId?: string;
}

/** The subject's threads: the description's own where it names no page, the page's on every version otherwise. */
function ofSubject({ taskId, pageId }: TaskCommentsSubject): SQL | undefined {
  return and(
    eq(descriptionCommentThread.taskId, taskId),
    pageId === undefined
      ? isNull(descriptionCommentThread.pageId)
      : eq(descriptionCommentThread.pageId, pageId),
  );
}

/** The subject's threads, on a task the account reaches. */
function onSubject(userId: string, subject: TaskCommentsSubject): SQL | undefined {
  return and(ofSubject(subject), taskSeenBy(userId));
}

/** A thread joined, or none, that is not the subject's. Note that a thread joined out reads as null, which this takes as another's. */
function offSubject(subject: TaskCommentsSubject): SQL {
  return not(sql`coalesce(${ofSubject(subject)}, false)`);
}

/** The subject a read's params name. */
function subjectOf({
  id,
  page,
}: {
  readonly id: string;
  readonly page: string;
}): TaskCommentsSubject {
  return page === DESCRIPTION_THREADS ? { taskId: id } : { taskId: id, pageId: page };
}

/** The account's membership of the task's workspace, which each statement joins. Note that membership is a join, as the record's live read reads it, rather than the held read's subquery. */
function memberOfTask(userId: string): SQL | undefined {
  return and(eq(member.organizationId, task.organizationId), eq(member.userId, userId));
}

/** The subject's threads, as `findThreads` reads them, those `narrowed` names alone where it names any. */
function threadsStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_COMMENTS_READ.parts.threads,
    {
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
        status: descriptionCommentThread.status,
        revision: descriptionCommentThread.revision,
      },
      instants: {
        createdAt: descriptionCommentThread.createdAt,
        updatedAt: descriptionCommentThread.updatedAt,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(descriptionCommentThread)
        .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .innerJoin(member, memberOfTask(userId))
        .where(and(onSubject(userId, subject), narrowed)),
  );
}

/** The entries of the subject's threads, as `findEntries` reads them, each with its place in its thread, those `narrowed` names alone where it names any. */
function entriesStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_COMMENTS_READ.parts.entries,
    {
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
      },
      instants: { createdAt: descriptionComment.createdAt, editedAt: descriptionComment.editedAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(descriptionComment)
        .innerJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .innerJoin(member, memberOfTask(userId))
        .leftJoin(user, eq(user.id, descriptionComment.userId))
        .where(
          and(eq(descriptionComment.taskId, subject.taskId), onSubject(userId, subject), narrowed),
        ),
  );
}

/** The files the subject's comments carry, without their bytes, as `findFiles` reads them, each with its place on its comment, those `narrowed` names alone where it names any. */
function filesStatement(userId: string, subject: TaskCommentsSubject, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_COMMENTS_READ.parts.files,
    {
      ordered: false,
      columns: {
        attachmentId: attachment.id,
        // Note that a file kept on no comment is joined out, so the comment it stands on is never null here, as `findFiles` reads it.
        entryId: sql<string>`${attachment.descriptionCommentId}`,
        // Note that a comment's file is kept under its name, as `findFiles` reads it.
        name: sql<string>`${attachment.name}`,
        mediaType: attachment.contentType,
        position: attachment.position,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(attachment)
        .innerJoin(descriptionComment, eq(descriptionComment.id, attachment.descriptionCommentId))
        .innerJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .innerJoin(task, eq(task.id, descriptionCommentThread.taskId))
        .innerJoin(member, memberOfTask(userId))
        .where(
          and(
            eq(attachment.taskId, subject.taskId),
            eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.COMMENT),
            onSubject(userId, subject),
            narrowed,
          ),
        ),
  );
}

/** The moved threads, entries, and files: each table's moved rows by their own key. */
function movedOf(moved: SyncMoved) {
  return {
    threads: moved.keys(descriptionCommentThreadSync, descriptionCommentThread.id),
    entries: moved.keys(descriptionCommentSync, descriptionComment.id),
    files: moved.keys(attachmentSync, attachment.id),
  };
}

/** Of the moved threads, entries, and files, those not of the subject's comments, which its reader never held: each selected as `id`. */
function withheldOf(subject: TaskCommentsSubject, moved: SyncMoved) {
  const keys = movedOf(moved);

  return {
    threads: liveStatementOf(
      queryBuilder
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(and(liveKeysIn(descriptionCommentThread.id, keys.threads), offSubject(subject))),
    ),
    entries: liveStatementOf(
      queryBuilder
        .select({ id: descriptionComment.id })
        .from(descriptionComment)
        .leftJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .where(and(liveKeysIn(descriptionComment.id, keys.entries), offSubject(subject))),
    ),
    files: liveStatementOf(
      queryBuilder
        .select({ id: attachment.id })
        .from(attachment)
        .leftJoin(
          descriptionComment,
          and(
            eq(descriptionComment.id, attachment.descriptionCommentId),
            eq(descriptionComment.kind, DESCRIPTION_COMMENT_ENTRY.COMMENT),
          ),
        )
        .leftJoin(
          descriptionCommentThread,
          eq(descriptionCommentThread.id, descriptionComment.threadId),
        )
        .where(and(liveKeysIn(attachment.id, keys.files), offSubject(subject))),
    ),
  };
}

/** The subject's task, where it moved and the account no longer reaches it, selected as `id`; none where it did not move. */
function lostTask(userId: string, taskId: string, moved: SyncMoved) {
  if (!moved.keys(taskSync, task.id).includes(taskId)) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(eq(task.id, taskId), not(taskReachableBy(userId)))),
  );
}

export const taskCommentsRead = bindLiveRead(TASK_COMMENTS_READ, {
  reads: [
    descriptionCommentThreadSync,
    descriptionCommentSync,
    attachmentSync,
    userSync,
    taskSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: (params) => {
    const subject = subjectOf(params);

    return {
      threads: threadsStatement(params.userId, subject),
      entries: entriesStatement(params.userId, subject),
      files: filesStatement(params.userId, subject),
    };
  },
  delta: {
    whole: [memberSync, githubPersonalTokenSync, githubRepositoryReadSync],
    anyTopic: [],
    own: {
      threads: descriptionCommentThreadSync,
      entries: descriptionCommentSync,
      files: { table: attachmentSync, column: attachment.id },
    },
    withheld: (params, moved) => withheldOf(subjectOf(params), moved),
    lost: ({ userId, id }, moved) => lostTask(userId, id, moved),
    statements: (params, moved) => {
      const subject = subjectOf(params);
      const keys = movedOf(moved);

      return {
        threads: threadsStatement(
          params.userId,
          subject,
          liveKeysIn(descriptionCommentThread.id, keys.threads),
        ),
        entries: entriesStatement(
          params.userId,
          subject,
          liveKeysIn(descriptionComment.id, keys.entries),
        ),
        files: filesStatement(params.userId, subject, liveKeysIn(attachment.id, keys.files)),
      };
    },
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readTaskHeader(userId, id)), (task) =>
      Option.isNone(task) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
});
