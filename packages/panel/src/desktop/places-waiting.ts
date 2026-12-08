import { feedNeedsYouCount, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import {
  type InboxAnyHolder,
  type InboxGroup,
  inboxWaitingAt,
  NEEDS_YOU,
} from "@repo/features/inbox-list-model";
import type { AppInboxTask, AppInboxTaskHolding } from "@repo/host/app-state";
import { type BarCount, STATUS_TONE, useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useInboxOn } from "../inbox-on.js";
import { useTaskListRows } from "../task-list-collections.js";
import { useFeedThreads } from "../tasks/use-feed-threads.js";
import { useInboxTaskHoldings, useInboxWaitingTasks } from "../tasks/use-inbox-slices.js";
import { useTasklessInboxGroups } from "../tasks/use-taskless-inbox-groups.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useListedInboxGroups } from "../tasks/use-waiting-items.js";
import type { SidebarTasksControl } from "./sidebar-open.js";

const NO_COUNTS: ReadonlyMap<string, number> = new Map();

function toDoByTask(
  holdings: readonly AppInboxTaskHolding[],
  waiting: readonly AppInboxTask[],
  now: number,
): ReadonlyMap<string, number> {
  const counted = new Map<string, number>();

  for (const { taskId, toDo } of holdings) {
    if (toDo !== undefined) counted.set(taskId, toDo);
  }

  for (const { taskId, items } of waiting) {
    const reminded = items.filter((item) => item.remindAt !== undefined && item.remindAt > now);
    counted.set(taskId, (counted.get(taskId) ?? items.length) - reminded.length);
  }

  return new Map([...counted].filter(([, count]) => count > 0));
}

export function useTasksWaiting(tasks: TasksControl): ReadonlyMap<string, number> {
  const now = useMinute();
  const holdings = useInboxTaskHoldings();
  const waiting = useInboxWaitingTasks();
  const byTask = useMemo(() => toDoByTask(holdings, waiting, now), [holdings, waiting, now]);

  return tasks.signedIn ? byTask : NO_COUNTS;
}

function waitingByWorkspace(
  waiting: readonly AppInboxTask[],
  workspaceOf: (taskId: string) => string | undefined,
  tasklessByWorkspace: ReadonlyMap<string | undefined, { readonly total: number }>,
  now: number,
): ReadonlyMap<string, number> {
  const counted = new Map<string, number>();

  for (const [workspaceId, { total }] of tasklessByWorkspace) {
    if (workspaceId !== undefined && total > 0) counted.set(workspaceId, total);
  }

  for (const { taskId, items } of waiting) {
    const workspaceId = workspaceOf(taskId);
    const due = items.filter((item) => item.remindAt === undefined || item.remindAt <= now);

    if (workspaceId === undefined || due.length === 0) continue;
    counted.set(workspaceId, (counted.get(workspaceId) ?? 0) + due.length);
  }

  return counted;
}

export type WaitingReader = Pick<
  SidebarTasksControl,
  "me" | "signedIn" | "agentsCarried" | "agents"
>;

export function useWorkspacesWaiting(tasks: WaitingReader): ReadonlyMap<string, number> {
  const now = useMinute();
  const waiting = useInboxWaitingTasks();
  const rows = useTaskListRows();

  const { groups: taskless } = useTasklessInboxGroups(
    undefined,
    tasks.agentsCarried,
    tasks.agents.models,
  );

  const me = tasks.me;
  const inboxOn = useInboxOn();

  const byWorkspace = useMemo(
    () =>
      waitingByWorkspace(
        waiting,
        (taskId) => rows.task(taskId)?.workspaceId,
        inboxWaitingAt(taskless, me, now).waiting,
        now,
      ),
    [waiting, rows, taskless, me, now],
  );

  return tasks.signedIn && inboxOn ? byWorkspace : NO_COUNTS;
}

const NO_AGENTS: readonly never[] = [];

export function useInboxViewCount(tasks: SidebarTasksControl): BarCount {
  const now = useMinute();
  const { groups } = useListedInboxGroups(tasks);
  const { threads } = useFeedThreads(tasks.me, tasks.workspace?.id);

  const { groups: taskless } = useTasklessInboxGroups(
    tasks.workspace?.id,
    tasks.agentsCarried,
    tasks.agents.models,
  );

  const me = tasks.me;

  const counted = useMemo(() => {
    const held: readonly InboxGroup<InboxAnyHolder>[] = [...groups, ...taskless];

    const entries = inboxFeedEntries({
      groups: held,
      threads,
      agents: NO_AGENTS,
      readerId: me,
      now,
    });

    return feedNeedsYouCount(entries);
  }, [groups, taskless, threads, now, me]);

  const value = tasks.signedIn ? counted : 0;

  return useMemo(() => {
    const noun = NEEDS_YOU.COUNT;

    return { value, noun: value === 1 ? noun.one : noun.many, tone: STATUS_TONE.ATTENTION };
  }, [value]);
}
