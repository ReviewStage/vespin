import { catchUpAsks } from "@repo/features/catch-up-model";
import { FEED_BADGE, feedBadge, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import {
  type InboxAnyHolder,
  type InboxGroup,
  inboxWaitingAt,
  NEEDS_YOU,
} from "@repo/features/inbox-list-model";
import type { AppInboxTask, AppInboxTaskHolding } from "@repo/host/app-state";
import { standingHolds } from "@repo/host/held-read";
import { type BarCount, STATUS_TONE, useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useFailedAgents, useTaskListRows } from "../task-list-collections.js";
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

export function useTasksWaiting(
  tasks: Pick<TasksControl, "signedIn">,
): ReadonlyMap<string, number> {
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

  return tasks.signedIn ? byWorkspace : NO_COUNTS;
}

export interface InboxViewCount {
  readonly count: BarCount;
  readonly unread: boolean;
}

export function taskListRead(tasks: SidebarTasksControl): boolean {
  return tasks.workspace !== undefined && (tasks.listKept || standingHolds(tasks.listStanding));
}

function useInboxEntries(tasks: SidebarTasksControl, now: number) {
  const workspaceId = tasks.workspace?.id;
  const { groups, read } = useListedInboxGroups(tasks);
  const feed = useFeedThreads(tasks.me, workspaceId);
  const { threads } = feed;
  const allFailed = useFailedAgents();

  const {
    groups: taskless,
    pending: tasklessPending,
    failed,
  } = useTasklessInboxGroups(workspaceId, tasks.agentsCarried, tasks.agents.models);

  const me = tasks.me;

  const entries = useMemo(() => {
    const held: readonly InboxGroup<InboxAnyHolder>[] = [...groups, ...taskless];

    const agents =
      workspaceId === undefined
        ? allFailed
        : allFailed.filter((agent) => agent.workspaceId === workspaceId);

    return inboxFeedEntries({ groups: held, threads, agents, readerId: me, now });
  }, [groups, taskless, threads, allFailed, workspaceId, now, me]);

  const itemsLanded = taskListRead(tasks) && !(read.pending || tasklessPending || failed);

  return { entries, landed: itemsLanded && feed.heldSome && !feed.pending };
}

export function useCatchUpCount(tasks: SidebarTasksControl): number | undefined {
  const now = useMinute();
  const { entries, landed } = useInboxEntries(tasks, now);
  const { me } = tasks;

  return useMemo(
    () => (landed ? catchUpAsks(entries, me, now).length : undefined),
    [landed, entries, me, now],
  );
}

export function useInboxViewCount(tasks: SidebarTasksControl): InboxViewCount {
  const { entries } = useInboxEntries(tasks, useMinute());
  const { badge } = useMemo(() => feedBadge(entries), [entries]);

  const signedIn = tasks.signedIn;
  const value = signedIn && badge.kind === FEED_BADGE.COUNT ? badge.count : 0;
  const unread = signedIn && badge.kind === FEED_BADGE.DOT;

  return useMemo(() => {
    const noun = NEEDS_YOU.COUNT;

    return {
      count: { value, noun: value === 1 ? noun.one : noun.many, tone: STATUS_TONE.ATTENTION },
      unread,
    };
  }, [value, unread]);
}
