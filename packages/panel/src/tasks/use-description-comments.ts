import { COMMENT_NOTE, commentRefusalNote } from "@repo/features/description-comment-notes";
import {
  DESCRIPTION_COMMENT_ACTION,
  type DescriptionCommentActionRequest,
  type DescriptionCommentStart,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import type { CommentHolder } from "@repo/features/link-grammar";
import type { ReadMark } from "@repo/features/read-mark";
import {
  FAILURE_CONDITION,
  FAILURE_SURFACE,
  type FailureSurface,
} from "@repo/features/shown-failure";
import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import {
  DESCRIPTION_COMMENT_CALL_FAILURE,
  type TasksCommentAnswer,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { windowRows } from "@repo/host/read-window";
import { STATUS_TONE } from "@repo/ui";
import type { DescriptionCommentsControl } from "@repo/ui/description-comments";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { DRAFT_PLACE, useDraftWriter } from "../composer-drafts.js";
import {
  type CommentSubject,
  descriptionCommentsQuery,
  descriptionCommentsRetryMutation,
  useHeld,
} from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  FIRST_DRAW,
  type FirstDraw,
  type SurfaceOpening,
} from "../surface-open-span.js";
import { useToast } from "../toast.js";
import { selectSyncApplied, useAppStateSlice } from "../use-app-state.js";
import { useRecountMediaComment } from "./media-comment-counts.js";

const UNANSWERED = { failure: DESCRIPTION_COMMENT_CALL_FAILURE.UNANSWERED } as const;

const NO_THREADS: readonly DescriptionCommentThread[] = [];

const SELECT_TASKS_APPLIED = selectSyncApplied(SYNC_FAMILY.TASKS.switch);

type StoredThread = PoolKindRows[typeof POOL_KIND.COMMENT_THREAD];

interface DrawnComments {
  readonly threads: readonly DescriptionCommentThread[] | undefined;
  readonly read: boolean;
  readonly failed: boolean;
  readonly refused: boolean;
  readonly local: boolean;
  readonly from: FirstDraw | undefined;
  readonly applied: boolean;
}

function oldestFirst(left: StoredThread, right: StoredThread): number {
  if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt;

  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function ownsThread(subject: CommentSubject, row: StoredThread): boolean {
  if (subject.pageId === undefined && subject.mediaId !== undefined) {
    return row.page === undefined && row.media?.id === subject.mediaId;
  }

  return (
    row.taskId === subject.taskId &&
    row.page?.id === subject.pageId &&
    row.media?.id === subject.mediaId
  );
}

function storedThreads(
  rows: readonly StoredThread[],
  subject: CommentSubject | undefined,
): readonly DescriptionCommentThread[] | undefined {
  if (subject === undefined) return undefined;
  const own = rows.filter((row) => ownsThread(subject, row));

  if (own.length === 0) return undefined;

  return [...own].sort(oldestFirst).map(({ taskId: _taskId, ...thread }) => thread);
}

function useDrawnComments(subject: CommentSubject | undefined): DrawnComments {
  const read = useQuery(descriptionCommentsQuery(subject));
  const held = useHeld(descriptionCommentsQuery(subject));
  const applied = useAppStateSlice(SELECT_TASKS_APPLIED) === true;
  const described = applied ? subject : undefined;
  const pageId = described?.pageId;

  const kept = usePoolRows(
    POOL_KIND.COMMENT_THREAD,
    pageId === undefined ? POOL_INDEX.TASK : POOL_INDEX.PAGE,
    pageId ?? described?.taskId,
  );

  const keptRows = windowRows(kept);
  const stored = useMemo(() => storedThreads(keptRows, described), [keptRows, described]);
  const { isSuccess, isError } = read;
  const { standing } = held;
  const heldRows = heldValue(held);
  const rows = read.data ?? (described === undefined ? undefined : heldRows);
  const heldLive = standing === HELD_STANDING.LIVE;
  const heldKept = standing === HELD_STANDING.KEPT;
  const refused = isError || standing === HELD_STANDING.NEVER_FAILED;

  const turnedAway =
    standing === HELD_STANDING.NEVER_FAILED && held.cause?._tag === FAILURE_FACT.HOSTED_REFUSED;

  return useMemo(() => {
    if (rows === undefined && !refused && stored !== undefined) {
      return {
        threads: stored,
        read: true,
        failed: false,
        refused: false,
        local: true,
        from: FIRST_DRAW.STORED,
        applied,
      };
    }

    const drawn = isSuccess || rows !== undefined;
    const from = !drawn ? undefined : heldKept ? FIRST_DRAW.KEPT : FIRST_DRAW.LIVE;

    return {
      threads: rows,
      read: drawn,
      failed: isError,
      refused: turnedAway && rows === undefined,
      local: heldLive,
      from,
      applied,
    };
  }, [rows, refused, turnedAway, stored, isSuccess, isError, heldLive, heldKept, applied]);
}

function useCommentsOpenSpan(
  taskId: string | undefined,
  onScreen: boolean,
  drawn: DrawnComments,
): void {
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const drawnNow = useRef(drawn);
  drawnNow.current = drawn;

  useEffect(() => {
    if (taskId === undefined || !onScreen) return;
    const { read, local, applied } = drawnNow.current;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.TASKS,
        kind: SURFACE_KIND.COMMENTS,
        switched: applied,
        heldSome: read,
        heldNewest: read && local,
      },
      taskId,
    );

    return () => {
      opening.current = undefined;
    };
  }, [taskId, onScreen]);

  const { read, failed, threads, from } = drawn;

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || (!read && !failed)) return;
    opening.current = undefined;

    if (read) endSurfaceOpen(begun, threads?.length ?? 0, from);
  }, [read, failed, threads, from, onScreen]);
}

function unsentWords(answer: TasksCommentAnswer): string | undefined {
  const unsent = "thread" in answer ? (answer.unsent ?? []) : [];

  return unsent.length === 0 ? undefined : COMMENT_NOTE.AGENT_AWAY;
}

function surfaceOf(action: DescriptionCommentActionRequest["action"]): FailureSurface {
  switch (action) {
    case DESCRIPTION_COMMENT_ACTION.REPLY:
      return FAILURE_SURFACE.DESCRIPTION_COMMENT_SEND;
    case DESCRIPTION_COMMENT_ACTION.EDIT:
      return FAILURE_SURFACE.DESCRIPTION_COMMENT_EDIT;
    case DESCRIPTION_COMMENT_ACTION.DELETE:
    case DESCRIPTION_COMMENT_ACTION.DELETE_THREAD:
      return FAILURE_SURFACE.DESCRIPTION_COMMENT_DELETE;
    case DESCRIPTION_COMMENT_ACTION.RESOLVE:
      return FAILURE_SURFACE.DESCRIPTION_THREAD_RESOLVE;
    case DESCRIPTION_COMMENT_ACTION.REOPEN:
      return FAILURE_SURFACE.DESCRIPTION_THREAD_REOPEN;
  }
}

export function useDescriptionComments(
  subject: CommentSubject | undefined,
  onScreen: boolean,
  holder?: CommentHolder,
): DescriptionCommentsControl | undefined {
  const drawn = useDrawnComments(subject);
  useCommentsOpenSpan(
    subject?.pageId === undefined && subject?.mediaId === undefined ? subject?.taskId : undefined,
    onScreen,
    drawn,
  );
  const { mutate: retryComments } = useMutation(descriptionCommentsRetryMutation());
  const { mutateAsync: sendStart } = useMutation(actMutation(ACT_KIND.TASKS_COMMENT_START));
  const { mutateAsync: sendCommentAct } = useMutation(actMutation(ACT_KIND.TASKS_COMMENT_ACT));
  const { mutateAsync: sendMark } = useMutation(actMutation(ACT_KIND.TASKS_COMMENT_MARK_READ));
  const recountMedia = useRecountMediaComment();
  const toast = useToast();
  const drafts = useDraftWriter();
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(new Map());
  const taskId = subject?.taskId;
  const home = taskId ?? subject?.pageId ?? subject?.mediaId;

  const takenBack = useCallback(
    (words: string, surface: FailureSurface, answer: TasksCommentAnswer) =>
      toast({
        replayUnmasked: true,
        words,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface,
          cause: "refused" in answer ? FAILURE_CONDITION.REFUSED : FAILURE_CONDITION.NOT_KEPT,
          about: taskId === undefined ? {} : { taskId },
        },
      }),
    [toast, taskId],
  );

  const note = useCallback((threadId: string, words: string | undefined) => {
    setNotes((was) => {
      const next = new Map(was);

      if (words === undefined) next.delete(threadId);
      else next.set(threadId, words);

      return next;
    });
  }, []);

  const start = useCallback(
    async (begun: DescriptionCommentStart) => {
      if (home === undefined) return { note: COMMENT_NOTE.NOT_POSTED };

      const answer = await sendStart(
        taskId === undefined ? { start: begun } : { taskId, start: begun },
      ).catch((): TasksCommentAnswer => UNANSWERED);

      if (!("thread" in answer)) {
        const words =
          "refused" in answer ? commentRefusalNote(answer.refused) : COMMENT_NOTE.NOT_POSTED;

        takenBack(words, FAILURE_SURFACE.DESCRIPTION_COMMENT_SEND, answer);

        return { note: words };
      }

      note(answer.thread.id, unsentWords(answer));

      return { thread: answer.thread };
    },
    [home, taskId, sendStart, note, takenBack],
  );

  const act = useCallback(
    async (threadId: string, action: DescriptionCommentActionRequest): Promise<boolean> => {
      if (home === undefined) return false;
      note(threadId, undefined);

      const answer = await sendCommentAct(
        taskId === undefined ? { threadId, action } : { taskId, threadId, action },
      ).catch((): TasksCommentAnswer => UNANSWERED);

      if ("thread" in answer || "deleted" in answer) {
        note(threadId, unsentWords(answer));

        return true;
      }

      const reply = action.action === DESCRIPTION_COMMENT_ACTION.REPLY;

      const words =
        "refused" in answer
          ? commentRefusalNote(answer.refused)
          : reply
            ? COMMENT_NOTE.NOT_POSTED
            : COMMENT_NOTE.NOT_CHANGED;

      if (reply) note(threadId, words);
      else takenBack(words, surfaceOf(action.action), answer);

      if (action.action === DESCRIPTION_COMMENT_ACTION.EDIT) {
        drafts.update(
          {
            kind: DRAFT_PLACE.DESCRIPTION_COMMENT,
            taskId: home,
            on: { threadId, entryId: action.entry },
          },
          (was) => ({ ...was, text: action.words }),
        );
      }

      return false;
    },
    [home, taskId, sendCommentAct, note, takenBack, drafts],
  );

  const { threads: rows, read: isSuccess, failed: isError, refused } = drawn;
  const pageId = subject?.pageId;
  const mediaId = subject?.mediaId;

  const look = useCallback(
    (threadId: string, readMark: ReadMark) => {
      sendMark({ threadId, readMark }).then(
        (marked) => {
          if (marked && mediaId !== undefined) recountMedia(mediaId);
        },
        () => undefined,
      );
    },
    [sendMark, mediaId, recountMedia],
  );

  const retry = useCallback(() => {
    if (home === undefined) return;
    retryComments({
      ...(taskId === undefined ? undefined : { taskId }),
      ...(pageId === undefined ? undefined : { pageId }),
      ...(mediaId === undefined ? undefined : { mediaId }),
    });
  }, [retryComments, home, taskId, pageId, mediaId]);

  return useMemo(
    () =>
      home === undefined || (taskId === undefined && refused)
        ? undefined
        : {
            taskId,
            ...(pageId === undefined ? undefined : { pageId }),
            ...(mediaId === undefined ? undefined : { mediaId }),
            ...(holder === undefined ? undefined : { holder }),
            threads: rows ?? NO_THREADS,
            read: isSuccess,
            failed: isError,
            onRetry: retry,
            notes,
            start,
            act,
            look,
          },
    [
      home,
      taskId,
      pageId,
      mediaId,
      holder,
      refused,
      rows,
      isSuccess,
      isError,
      retry,
      notes,
      start,
      act,
      look,
    ],
  );
}
