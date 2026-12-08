import { READ_MARK, type ReadMark, readsUnread } from "@repo/features/read-mark";
import { readMarkStay } from "@repo/features/read-mark-stay";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  DESCRIPTION_ACTOR,
  type DescriptionSectionEdit,
  type Task,
  type TaskSummary,
} from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE } from "@repo/ui";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { createStore, useSelector } from "@tanstack/react-store";
import { useCallback, useEffect, useMemo, useState } from "react";
import { actMutation, pressMutation } from "../act-mutations.js";
import { useMutationCalls } from "../mutation-calls.js";
import { useSteadyDoor } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { showToast } from "../toast.js";

const LOOK_REFUSED = "Couldn't mark this task as read.";

const LOOK_REFUSED_SUBJECT = "task-look-refused";

interface Visit {
  readonly taskId: string | undefined;
  readonly readerId: string | undefined;
  readonly mark: number | undefined;
  readonly opened: number | undefined;
  readonly changed: ReadonlySet<string>;
}

export interface TaskLooks {
  readonly changed: ReadonlySet<string>;
  readonly dismiss: () => void;
}

const NOTHING_CHANGED: ReadonlySet<string> = new Set();

export const NO_LOOKS: TaskLooks = { changed: NOTHING_CHANGED, dismiss: () => undefined };

const watchedStore = createStore<string | undefined>(undefined);

function sectionSavesOf(task: Task): readonly DescriptionSectionEdit[] {
  return task.sectionEdits ?? [];
}

function newestSaveOf(task: Task): number {
  return Math.max(
    task.updatedAt,
    ...(task.lastEdit === undefined ? [] : [task.lastEdit.at]),
    ...sectionSavesOf(task).map((edit) => edit.at),
  );
}

function newestChangeOf(task: Pick<TaskSummary, "updatedAt" | "agents">): number {
  return Math.max(task.updatedAt, task.agents?.activityAt ?? task.updatedAt);
}

function readersOwn(edit: DescriptionSectionEdit, readerId: string | undefined): boolean {
  if (edit.actor !== DESCRIPTION_ACTOR.DEVELOPER) return false;

  return edit.by === undefined || readerId === undefined || edit.by.userId === readerId;
}

function visited(
  task: Task | undefined,
  readerId: string | undefined,
  mark: number | undefined,
  opened: number | undefined,
): Visit {
  if (task === undefined)
    return {
      taskId: undefined,
      readerId,
      mark: undefined,
      opened: undefined,
      changed: NOTHING_CHANGED,
    };

  const changed =
    mark === undefined || opened === undefined
      ? NOTHING_CHANGED
      : new Set(
          sectionSavesOf(task)
            .filter((edit) => !readersOwn(edit, readerId) && edit.at > mark && edit.at <= opened)
            .map((edit) => edit.section),
        );

  return { taskId: task.id, readerId, mark, opened, changed };
}

function revisited(
  held: Visit | undefined,
  task: Task | undefined,
  readerId: string | undefined,
  mark: number | undefined,
): Visit {
  if (task === undefined) return visited(undefined, readerId, undefined, undefined);

  if (held !== undefined && held.taskId === task.id)
    return visited(task, readerId, held.mark, held.opened);

  return visited(task, readerId, mark, newestSaveOf(task));
}

export function useTaskLooks(
  task: Task | undefined,
  readerId: string | undefined,
  row?: Pick<TaskSummary, "readThrough" | "agents">,
): TaskLooks {
  const [visit, setVisit] = useState(() => revisited(undefined, task, readerId, row?.readThrough));
  let current = visit;

  if (visit.taskId !== task?.id || visit.readerId !== readerId) {
    current = revisited(visit, task, readerId, row?.readThrough);
    setVisit(current);
  }

  const taskId = task?.id;
  const activityAt = row?.agents?.activityAt;
  const { mutateAsync: markTaskRead } = useMutationCalls(actMutation(ACT_KIND.TASKS_MARK_READ));

  const lookAtTask = useCallback(
    (taskId: string, readMark: ReadMark) => {
      markTaskRead({ taskId, readMark }).then(
        (marked) => {
          if (marked) return;
          showToast({
            replayUnmasked: true,
            words: LOOK_REFUSED,
            subject: LOOK_REFUSED_SUBJECT,
            tone: STATUS_TONE.DANGER,
            failure: {
              surface: FAILURE_SURFACE.ACT,
              act: ACT_KIND.TASKS_MARK_READ,
              cause: marked,
              about: { taskId },
            },
          });
        },
        () => undefined,
      );
    },
    [markTaskRead],
  );

  const stay = useMemo(() => readMarkStay(lookAtTask), [lookAtTask]);

  useEffect(() => {
    if (taskId === undefined) return;
    watchedStore.setState(() => taskId);
    stay.open(taskId);

    return () => {
      watchedStore.setState(() => undefined);
      stay.seen(taskId);
    };
  }, [taskId, stay]);

  useEffect(() => {
    if (taskId !== undefined) stay.moved(taskId, activityAt);
  }, [taskId, activityAt, stay]);

  const dismiss = useSteadyDoor(() => {
    setVisit((held) =>
      held.taskId === taskId ? { ...held, mark: held.opened, changed: NOTHING_CHANGED } : held,
    );

    if (taskId !== undefined) stay.seen(taskId);
  });

  const { changed } = current;

  return useMemo(() => ({ changed, dismiss }), [changed, dismiss]);
}

export function useUnreadTasks({ staged }: { staged: boolean }): (task: TaskSummary) => boolean {
  return useUnreadWatching({ staged, watched: useSelector(watchedStore) });
}

export function useTaskUnread(task: TaskSummary | undefined, staged: boolean): boolean | undefined {
  const taskId = task?.id;

  const watchedHere = useSelector(
    watchedStore,
    (watched) => watched !== undefined && watched === taskId,
  );

  if (task === undefined) return undefined;

  return unreadWatching(task, staged, watchedHere ? task.id : undefined);
}

function useUnreadWatching({
  staged,
  watched,
}: {
  staged: boolean;
  watched: string | undefined;
}): (task: TaskSummary) => boolean {
  return useCallback((task) => unreadWatching(task, staged, watched), [staged, watched]);
}

function unreadWatching(task: TaskSummary, staged: boolean, watched: string | undefined): boolean {
  if (staged) return false;

  if (task.markedUnread === true) return true;

  return task.id !== watched && readsUnread(task, newestChangeOf(task));
}

export interface ReadMarks {
  readonly watched: string | undefined;
  readonly markedUnread: (taskId: string) => boolean;
  readonly mark: (task: Pick<TaskSummary, "id">, unread: boolean) => void;
}

function readMarkOf(unread: boolean): ReadMark {
  return unread ? READ_MARK.UNREAD : READ_MARK.READ;
}

export function useReadMark(): ReadMarks["mark"] {
  const { mutate: markTaskRead } = useMutationCalls(pressMutation(ACT_KIND.TASKS_MARK_READ));

  return useCallback(
    (task, unread) => markTaskRead({ taskId: task.id, readMark: readMarkOf(unread) }),
    [markTaskRead],
  );
}

export function useReadMarks(): ReadMarks {
  const { tasks } = useTaskListCollections();

  const { data: markedRows } = useLiveQuery((q) =>
    q.from({ task: tasks }).where(({ task }) => eq(task.markedUnread, true)),
  );

  const marked = useMemo(() => new Set(markedRows.map((task) => task.id)), [markedRows]);
  const watched = useSelector(watchedStore);
  const mark = useReadMark();

  return { watched, markedUnread: (taskId) => marked.has(taskId), mark };
}

export function useMarkedUnread(taskId: string): boolean {
  return useTaskListRow(useTaskListCollections().tasks, taskId)?.markedUnread === true;
}
