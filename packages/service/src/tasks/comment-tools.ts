import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { DescriptionCommentWriterRef } from "@repo/database/models/comment-thread-rows";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
} from "@repo/database/models/comment-thread-writes";
import {
  actOnCommentThread,
  type CommentThreadHolder,
  readCommentThread,
  readCommentThreadHolder,
} from "@repo/database/models/comment-threads";
import {
  readDescriptionCommentThread,
  readDescriptionCommentThreads,
} from "@repo/database/models/description-comments";
import { readMediaCopiesCommentThreads } from "@repo/database/models/media-comments";
import { readPageCommentThreads } from "@repo/database/models/page-comments";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentAsked,
  type DescriptionCommentEntry,
  type DescriptionCommentThread,
  type DescriptionCommentThreadAnswer,
  descriptionCommentMediaIdSchema,
  descriptionCommentWordsSchema,
} from "@repo/features/description-comment-wire";
import { isUuid } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { type AgentViewer, holderRefusal, SIDE_USE } from "../agents/answer-reach.js";
import { TASK_REF_INPUT, TASK_REF_WORDS } from "../agents/task-ref.js";
import {
  ACTION_RESULT_STATUS,
  EXCESS_KEYS,
  type UnparsedWireValue,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";
import { actOnDescriptionCommentThread } from "./description-comment-writes.js";

export interface CommentToolBinding {
  readonly taskId?: string | undefined;
  readonly workspaceId?: string | undefined;
  readonly writer: DescriptionCommentWriterRef;
  readonly viewer?: AgentViewer;
}

export const COMMENT_TOOL_REFUSAL = {
  UNREADABLE: "The input is not one this tool takes.",
  NO_STATUS: `Name which threads to read as status: ${Object.values(DESCRIPTION_COMMENT_STATUS).join(" or ")}.`,
  NO_TASK_NAMED: `Name the task whose comments to act on as taskId, by ${TASK_REF_WORDS}, or leave it out for a picture's thread.`,
  NO_SUBJECT:
    "Name whose threads to read: the task as taskId, or a page or a picture or video on its own as page or media.",
  NO_THREAD: "No thread of this task has that id; read_comments lists them.",
  NO_THREAD_SEEN: "No thread you can open in your workspace has that id; read_comments lists them.",
  NO_MEDIA: "No picture or video you can open in your workspace has that id.",
  SHORT_MEDIA: `media takes a picture's or video's whole id, as ${AGENT_TOOL.SHOW_MEDIA} answered it or ${AGENT_TOOL.READ_CHAT_THREAD} names it on a chat message, never the start of one.`,
  NO_PAGE: `No page you can open in your workspace has that id; ${AGENT_TOOL.READ_PAGE} reads one by its id.`,
  NO_TASK: `No task of your workspace has that id; ${AGENT_TOOL.LIST_TASKS} names them.`,
  RESOLVED: `The thread is resolved; reopen it with ${AGENT_TOOL.UPDATE_COMMENT} before replying.`,
  UNAVAILABLE: "The comments could not be reached; try again.",
} as const;

const TASK_ID = Schema.optionalKey(
  describeWire(
    TASK_REF_INPUT,
    `The task whose description's comments to act on, your own or another of your workspace, by ${TASK_REF_WORDS}; leave it out for a thread on a picture or video that stands on no task.`,
  ),
);

const THREAD_ID = describeWire(wireUuidSchema, "The thread's id, as read_comments lists it.");

const readCommentedTask = readEither(Schema.Struct({ taskId: TASK_ID }), {
  excess: EXCESS_KEYS.DROP,
});

const READ_INPUT = Schema.Struct({
  taskId: TASK_ID,
  page: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      `A page, by the id ${AGENT_TOOL.SHOW_PAGE} answered or a mention of it names, to read its threads instead of the description's: one of the task's where you name taskId, or on its own any page of your workspace, such as a Manager's or one shown on no task.`,
    ),
  ),
  media: Schema.optionalKey(
    describeWire(
      descriptionCommentMediaIdSchema,
      "A picture or video, by its id (a thread's mediaId), to read its threads instead of the description's: one of the task's where you name taskId, or on its own any your workspace shows you, such as one in a Manager's chat.",
    ),
  ),
  status: describeWire(
    Schema.Literals(Object.values(DESCRIPTION_COMMENT_STATUS)),
    "Which threads to read: open or resolved.",
  ),
});

const readStatus = readEither(Schema.Struct({ status: READ_INPUT.fields.status }), {
  excess: EXCESS_KEYS.DROP,
});

const REPLY_INPUT = Schema.Struct({
  taskId: TASK_ID,
  thread: THREAD_ID,
  words: describeWire(
    descriptionCommentWordsSchema,
    "The reply, in plain words: what the thread asked of you, answered.",
  ),
});

const UPDATE_INPUT = Schema.Struct({
  taskId: TASK_ID,
  thread: THREAD_ID,
  resolved: describeWire(
    Schema.Boolean,
    "true to resolve the thread once what it asked is settled; false to reopen a resolved one where it is unsettled again.",
  ),
});

export const READ_COMMENTS_TOOL = {
  name: AGENT_TOOL.READ_COMMENTS,
  description:
    "Read the comment threads on the description of the task taskId names, your own task or any other of your workspace, or on one of its pages or media attachments where you name page or media, or on a page or a picture or video alone where you name page or media without taskId: each thread's id, the words of the description it is on and their section, " +
    "whether those words were since deleted, and every comment with who wrote it, when, and the names of the files it carries. A page's thread names the version it was left on and the element it is on, by its words and its path, or none for the whole page. A media thread names mediaId, normalized mediaRegion when pinned to a box or point, and mediaTimestampMs when left on a video timestamp. The open threads or " +
    "the resolved ones, as status names. Reading asks nothing of you: reply only to a thread someone sent you.",
  inputSchema: READ_INPUT,
} as const;

export const REPLY_TO_COMMENT_TOOL = {
  name: AGENT_TOOL.REPLY_TO_COMMENT,
  description:
    "Reply in one comment thread, by the thread's id, as yourself: on the description, a page, or a picture of the task taskId names, or, leaving taskId out, on any thread " +
    "you can open in your workspace, such as one on a picture in a Manager's chat; whoever can open what it is on sees it beside it. Reply where someone sent you the thread, answering what it asks; your replies send the thread to no one.",
  inputSchema: REPLY_INPUT,
} as const;

export const UPDATE_COMMENT_TOOL = {
  name: AGENT_TOOL.UPDATE_COMMENT,
  description:
    "Resolve or reopen one comment thread, by the thread's id: on the task taskId names, or, leaving taskId out, any thread you can open in your workspace. " +
    "A resolved thread leaves the margin of what it is on and stays in its history.",
  inputSchema: UPDATE_INPUT,
} as const;

const COMMENT_TOOLS = [READ_COMMENTS_TOOL, REPLY_TO_COMMENT_TOOL, UPDATE_COMMENT_TOOL] as const;

type CommentTool = (typeof COMMENT_TOOLS)[number];

export type CommentToolName = CommentTool["name"];

export function commentToolRejected(reason: string): WireRecord {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

export function commentedTaskOf(
  input: UnparsedWireValue,
): Result.Result<string | undefined, string> {
  const read = readCommentedTask(input);

  return Result.isSuccess(read)
    ? Result.succeed(read.success.taskId)
    : Result.fail(COMMENT_TOOL_REFUSAL.NO_TASK_NAMED);
}

function writerOf(entry: DescriptionCommentEntry): string {
  switch (entry.writer.actor) {
    case DESCRIPTION_COMMENT_ACTOR.AGENT:
      return entry.writer.agentId === undefined ? "agent" : `agent ${entry.writer.agentId}`;
    case DESCRIPTION_COMMENT_ACTOR.MEMBER:
      return entry.writer.by?.name ?? "a former member";
  }
}

function askedName(asked: DescriptionCommentAsked | undefined): string {
  return `agent ${asked?.agentId ?? ""}`;
}

function threadRead(thread: DescriptionCommentThread): WireRecord {
  const comments = thread.entries
    .filter((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT)
    .map((entry) => ({
      by: writerOf(entry),
      at: new Date(entry.at).toISOString(),
      words: entry.words ?? "",
      ...(entry.files === undefined
        ? undefined
        : { files: entry.files.map((file) => ({ name: file.name, type: file.mediaType })) }),
    }));

  const asked = thread.entries
    .filter((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.ASKED && entry.asked !== undefined)
    .map((entry) => ({ by: writerOf(entry), to: askedName(entry.asked) }));

  const where =
    thread.page !== undefined
      ? { page: thread.page }
      : thread.media !== undefined
        ? {
            mediaId: thread.media.id,
            ...(thread.media.region === undefined
              ? undefined
              : { mediaRegion: thread.media.region }),
            ...(thread.media.timestampMs === undefined
              ? undefined
              : { mediaTimestampMs: thread.media.timestampMs }),
          }
        : thread.anchor === undefined
          ? { onWordsDeleted: true }
          : undefined;

  return {
    thread: thread.id,
    state: thread.status,
    section: thread.section,
    on: thread.quote,
    ...where,
    comments,
    ...(asked.length === 0 ? undefined : { asked }),
  };
}

export function commentAnswerRead(answer: DescriptionCommentThreadAnswer): WireRecord {
  if ("refused" in answer) return commentToolRejected(answer.refused);

  if ("deleted" in answer) return commentToolRejected(COMMENT_TOOL_REFUSAL.NO_THREAD);

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    ...threadRead(answer.thread),
    ...(answer.unsent === undefined ? undefined : { unsent: answer.unsent.map(askedName) }),
  };
}

function written(outcome: DescriptionCommentOutcome, onTask: boolean): WireRecord {
  if (outcome.status === DESCRIPTION_COMMENT_OUTCOME.NO_TASK)
    return commentToolRejected(COMMENT_TOOL_REFUSAL.NO_TASK);

  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE)
    return commentToolRejected(
      onTask ? COMMENT_TOOL_REFUSAL.NO_THREAD : COMMENT_TOOL_REFUSAL.NO_THREAD_SEEN,
    );

  return commentAnswerRead(outcome.answer);
}

type CommentToolAction =
  | {
      readonly action: typeof DESCRIPTION_COMMENT_ACTION.REPLY;
      readonly clientKey: string;
      readonly words: string;
    }
  | {
      readonly action:
        | typeof DESCRIPTION_COMMENT_ACTION.RESOLVE
        | typeof DESCRIPTION_COMMENT_ACTION.REOPEN;
    };

function threadsRead(
  threads: readonly DescriptionCommentThread[],
  status: DescriptionCommentThread["status"],
): WireRecord {
  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    threads: threads.flatMap((thread) => (thread.status === status ? [threadRead(thread)] : [])),
  };
}

export function runCommentTool(
  name: CommentToolName,
  binding: CommentToolBinding,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const { taskId, workspaceId, writer, viewer } = binding;
  const onTask = taskId !== undefined;

  const act = (thread: string, action: CommentToolAction) =>
    Effect.map(
      taskId === undefined
        ? actOnCommentThread(writer, thread, action, workspaceId)
        : actOnDescriptionCommentThread(writer, taskId, thread, action),
      (outcome) => written(outcome, onTask),
    );

  const threadOf = (thread: string) =>
    Effect.map(
      taskId === undefined
        ? Effect.flatMap(memberDb(writer.userId), (db) =>
            readCommentThread(db, thread, workspaceId),
          )
        : Effect.flatMap(memberDb(writer.userId), (db) =>
            readDescriptionCommentThread(db, taskId, thread),
          ),
      Option.getOrUndefined,
    );

  const heldAway = (
    held: Option.Option<CommentThreadHolder>,
    use: (typeof SIDE_USE)[keyof typeof SIDE_USE],
    hidden: string,
  ) =>
    Option.isNone(held) ? Effect.succeed(hidden) : holderRefusal(viewer, held.value, use, hidden);

  const threadShut = (thread: string) =>
    viewer === undefined || taskId !== undefined
      ? Effect.succeed(undefined)
      : Effect.flatMap(
          Effect.flatMap(memberDb(writer.userId), (db) => readCommentThreadHolder(db, thread)),
          (held) => heldAway(held, SIDE_USE.WRITE, COMMENT_TOOL_REFUSAL.NO_THREAD_SEEN),
        );

  const threadsSeen = (threads: readonly DescriptionCommentThread[]) =>
    viewer === undefined
      ? Effect.succeed(threads)
      : Effect.filter(threads, ({ id }) =>
          Effect.map(
            Effect.flatMap(
              Effect.flatMap(memberDb(writer.userId), (db) => readCommentThreadHolder(db, id)),
              (held) => heldAway(held, SIDE_USE.READ, COMMENT_TOOL_REFUSAL.NO_THREAD_SEEN),
            ),
            (hidden) => hidden === undefined,
          ),
        );

  const run = Effect.gen(function* () {
    switch (name) {
      case AGENT_TOOL.READ_COMMENTS: {
        if (Result.isFailure(readStatus(input)))
          return commentToolRejected(COMMENT_TOOL_REFUSAL.NO_STATUS);
        const read = readEither(READ_INPUT)(input);

        if (Result.isFailure(read)) return commentToolRejected(COMMENT_TOOL_REFUSAL.UNREADABLE);
        const { page, media, status } = read.success;

        if (page !== undefined && media !== undefined) {
          return commentToolRejected(COMMENT_TOOL_REFUSAL.UNREADABLE);
        }

        if (taskId === undefined) {
          if (page !== undefined) {
            const threads = yield* readPageCommentThreads(
              yield* memberDb(writer.userId),
              page,
              workspaceId,
            );

            if (Option.isNone(threads)) return commentToolRejected(COMMENT_TOOL_REFUSAL.NO_PAGE);

            return threadsRead(yield* threadsSeen(threads.value), status);
          }

          if (media === undefined) return commentToolRejected(COMMENT_TOOL_REFUSAL.NO_SUBJECT);

          if (!isUuid(media)) return commentToolRejected(COMMENT_TOOL_REFUSAL.SHORT_MEDIA);

          const threads = yield* readMediaCopiesCommentThreads(
            yield* memberDb(writer.userId),
            media,
            workspaceId,
          );

          if (Option.isNone(threads)) return commentToolRejected(COMMENT_TOOL_REFUSAL.NO_MEDIA);

          return threadsRead(yield* threadsSeen(threads.value), status);
        }

        const subject =
          page !== undefined
            ? { pageId: page }
            : media !== undefined
              ? { mediaId: media }
              : undefined;

        const threads = yield* readDescriptionCommentThreads(
          yield* memberDb(writer.userId),
          taskId,
          subject,
        );

        if (Option.isNone(threads)) return commentToolRejected(COMMENT_TOOL_REFUSAL.NO_TASK);

        return threadsRead(threads.value, status);
      }

      case AGENT_TOOL.REPLY_TO_COMMENT: {
        const read = readEither(REPLY_INPUT)(input);

        if (Result.isFailure(read)) return commentToolRejected(COMMENT_TOOL_REFUSAL.UNREADABLE);
        const shut = yield* threadShut(read.success.thread);

        if (shut !== undefined) return commentToolRejected(shut);
        const thread = yield* threadOf(read.success.thread);

        if (thread?.status === DESCRIPTION_COMMENT_STATUS.RESOLVED)
          return commentToolRejected(COMMENT_TOOL_REFUSAL.RESOLVED);

        return yield* act(read.success.thread, {
          action: DESCRIPTION_COMMENT_ACTION.REPLY,
          clientKey: randomUUID(),
          words: read.success.words,
        });
      }

      case AGENT_TOOL.UPDATE_COMMENT: {
        const read = readEither(UPDATE_INPUT)(input);

        if (Result.isFailure(read)) return commentToolRejected(COMMENT_TOOL_REFUSAL.UNREADABLE);
        const shut = yield* threadShut(read.success.thread);

        if (shut !== undefined) return commentToolRejected(shut);

        const action = read.success.resolved
          ? DESCRIPTION_COMMENT_ACTION.RESOLVE
          : DESCRIPTION_COMMENT_ACTION.REOPEN;

        return yield* act(read.success.thread, { action });
      }
    }
  });

  return run.pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(commentToolRejected(COMMENT_TOOL_REFUSAL.UNAVAILABLE))),
  );
}

export function openThreadsText(threads: readonly DescriptionCommentThread[]): readonly string[] {
  const open = threads.filter((thread) => thread.status === DESCRIPTION_COMMENT_STATUS.OPEN);

  if (open.length === 0) return [];

  return [OPEN_THREADS_MARKER, ...open.map((thread) => JSON.stringify(threadRead(thread)))];
}

const OPEN_THREADS_MARKER = "[open comment threads]";
