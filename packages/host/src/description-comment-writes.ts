import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentActionRequest,
  type DescriptionCommentEntry,
  type DescriptionCommentReaction,
  type DescriptionCommentStart,
  type DescriptionCommentWriter,
} from "@repo/features/description-comment-wire";
import { sectionAt } from "@repo/features/description-sections";
import { markedAs, type ReadMark, readMarkOf } from "@repo/features/read-mark";
import type {
  TasksCommentActParams,
  TasksCommentAnswer,
  TasksCommentMarkAnswer,
  TasksCommentMarkReadParams,
  TasksCommentStartParams,
} from "@repo/features/tasks-view";
import {
  type FieldChange,
  type Refused,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect } from "effect";
import { COMMENT_THREAD, type CommentThreadRow } from "./description-comment-reads.js";

type CommentMember = NonNullable<DescriptionCommentWriter["by"]>;

export interface DescriptionCommentWritesDependencies {
  readonly start: (
    taskId: string | undefined,
    start: DescriptionCommentStart,
  ) => Effect.Effect<TasksCommentAnswer>;
  readonly act: (
    taskId: string | undefined,
    threadId: string,
    action: DescriptionCommentActionRequest,
  ) => Effect.Effect<TasksCommentAnswer>;
  readonly mark: (threadId: string, readMark: ReadMark) => Effect.Effect<TasksCommentMarkAnswer>;
  readonly member: () => CommentMember | undefined;
  readonly now: () => number;
}

function drawnComment(
  member: CommentMember | undefined,
  clientKey: string,
  words: string,
  at: number,
): DescriptionCommentEntry {
  return {
    id: clientKey,
    kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
    writer: {
      actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
      ...(member === undefined ? undefined : { by: member }),
    },
    words,
    at,
  };
}

function placed(start: DescriptionCommentStart) {
  if ("media" in start) {
    return {
      scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
      quote: start.quote ?? "",
      media: start.media,
      section: "",
    };
  }

  if (!("page" in start)) {
    return {
      scope: start.scope,
      quote: start.quote,
      anchor: start.anchor,
      section: sectionAt(start.text, start.anchor.from),
    };
  }

  const { element } = start;
  const page = { id: start.page.id, version: start.page.version };

  if (element === undefined) {
    return { scope: DESCRIPTION_COMMENT_SCOPE.PAGE, quote: "", page, section: "" };
  }

  return {
    scope:
      element.words === true ? DESCRIPTION_COMMENT_SCOPE.WORDS : DESCRIPTION_COMMENT_SCOPE.ELEMENT,
    quote: element.quote,
    page: { ...page, element: element.path },
    section: element.section,
  };
}

function drawnThread(
  { taskId, start }: TasksCommentStartParams,
  member: CommentMember | undefined,
  at: number,
): CommentThreadRow {
  return {
    id: start.id ?? "",
    ...(taskId === undefined ? undefined : { taskId }),
    ...placed(start),
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [drawnComment(member, start.clientKey, start.words, at)],
    createdAt: at,
    updatedAt: at,
    revision: 0,
  };
}

function holdsReply(
  row: CommentThreadRow,
  member: CommentMember | undefined,
  words: string,
): boolean {
  return row.entries.some(
    (entry) =>
      entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT &&
      entry.writer.by?.userId === member?.userId &&
      entry.words === words,
  );
}

function keptFiles(
  entry: DescriptionCommentEntry,
  keep: readonly string[] | undefined,
): DescriptionCommentEntry {
  if (keep === undefined || entry.files === undefined) return entry;
  const { files, ...rest } = entry;
  const kept = keep.flatMap((id) => files.filter((file) => file.attachmentId === id));

  return kept.length === 0 ? rest : { ...rest, files: kept };
}

export function reactionPressed(
  entry: DescriptionCommentEntry,
  reaction: DescriptionCommentReaction,
  reacted: boolean,
): DescriptionCommentEntry {
  const { reactions = [], ...rest } = entry;

  const others = reactions.filter(
    ({ kind, by }) => kind !== reaction.kind || by.userId !== reaction.by.userId,
  );

  if (reacted)
    return others.length < reactions.length
      ? entry
      : { ...entry, reactions: [...reactions, reaction] };

  return others.length === 0 ? rest : { ...rest, reactions: others };
}

function actChange(
  { action, emoji }: TasksCommentActParams,
  member: CommentMember | undefined,
  at: number,
): FieldChange<CommentThreadRow> {
  switch (action.action) {
    case DESCRIPTION_COMMENT_ACTION.REPLY:
      return (row) =>
        holdsReply(row, member, action.words)
          ? {}
          : {
              entries: [...row.entries, drawnComment(member, action.clientKey, action.words, at)],
            };
    case DESCRIPTION_COMMENT_ACTION.EDIT:
      return (row) => ({
        entries: row.entries.map((entry) =>
          entry.id !== action.entry ||
          (entry.words === action.words &&
            action.keep === undefined &&
            action.attachments === undefined)
            ? entry
            : { ...keptFiles(entry, action.keep), words: action.words, editedAt: at },
        ),
      });
    case DESCRIPTION_COMMENT_ACTION.DELETE:
      return (row) =>
        row.entries.find((entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT)?.id ===
        action.entry
          ? ROW_GONE
          : { entries: row.entries.filter((entry) => entry.id !== action.entry) };
    case DESCRIPTION_COMMENT_ACTION.RESOLVE:
      return () => ({ status: DESCRIPTION_COMMENT_STATUS.RESOLVED });
    case DESCRIPTION_COMMENT_ACTION.REOPEN:
      return () => ({ status: DESCRIPTION_COMMENT_STATUS.OPEN });
    case DESCRIPTION_COMMENT_ACTION.DELETE_THREAD:
      return () => ROW_GONE;
    case DESCRIPTION_COMMENT_ACTION.REACT: {
      if (member === undefined || emoji === undefined) return () => ({});
      const reaction = { kind: action.kind, emoji, by: member };

      return (row) => ({
        entries: row.entries.map((entry) =>
          entry.id === action.entry ? reactionPressed(entry, reaction, action.reacted) : entry,
        ),
      });
    }
  }
}

function writtenOf(
  taskId: string | undefined,
  answer: TasksCommentAnswer,
  made: boolean,
): Written<FieldChange<CommentThreadRow>, TasksCommentAnswer> | Refused<TasksCommentAnswer> {
  if ("deleted" in answer) {
    return { answer, txid: answer.txid, taken: () => ROW_GONE };
  }

  if (!("thread" in answer)) return { refused: answer };
  const { thread } = answer;

  return {
    answer,
    txid: answer.txid,
    taken: made ? { made: taskId === undefined ? thread : { ...thread, taskId } } : () => thread,
  };
}

export function descriptionCommentWrites(dependencies: DescriptionCommentWritesDependencies) {
  const { member, now } = dependencies;

  const started: WriteDeclaration<
    CommentThreadRow,
    FieldChange<CommentThreadRow>,
    TasksCommentStartParams,
    TasksCommentAnswer
  > = {
    kind: COMMENT_THREAD,
    keys: ({ start }) => (start.id === undefined ? [] : [start.id]),
    change: (params) => ({ made: drawnThread(params, member(), now()) }),
    send: ({ taskId, start }) =>
      Effect.map(dependencies.start(taskId, start), (answer) => writtenOf(taskId, answer, true)),
  };

  const acted: WriteDeclaration<
    CommentThreadRow,
    FieldChange<CommentThreadRow>,
    TasksCommentActParams,
    TasksCommentAnswer
  > = {
    kind: COMMENT_THREAD,
    keys: ({ threadId }) => [threadId],
    change: (params) => actChange(params, member(), now()),
    send: ({ taskId, threadId, action }) =>
      Effect.map(dependencies.act(taskId, threadId, action), (answer) =>
        writtenOf(taskId, answer, false),
      ),
  };

  const marked: WriteDeclaration<
    CommentThreadRow,
    FieldChange<CommentThreadRow>,
    TasksCommentMarkReadParams,
    boolean
  > = {
    kind: COMMENT_THREAD,
    keys: ({ threadId }) => [threadId],
    change:
      ({ readMark }) =>
      (row) =>
        row.readThrough === undefined ? {} : markedAs(readMark, row, now()),
    send: ({ threadId, readMark }) =>
      Effect.map(
        dependencies.mark(threadId, readMark),
        (answer): Written<FieldChange<CommentThreadRow>, boolean> | Refused<boolean> =>
          "failure" in answer
            ? { refused: false }
            : { answer: true, txid: answer.txid, taken: () => readMarkOf(answer) },
      ),
  };

  return { started, acted, marked };
}
