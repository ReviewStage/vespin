import { feedNeedsYouCount, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import {
  INBOX_SHOW,
  INBOX_SHOW_COUNT,
  type InboxAnyHolder,
  type InboxGroup,
  type InboxShow,
  inboxAtNow,
  inboxCounts,
  inboxWaitingAt,
  NEEDS_YOU,
} from "@repo/features/inbox-list-model";
import type { AppInboxTask, AppInboxTaskHolding } from "@repo/host/app-state";
import { EXPERIMENT } from "@repo/settings";
import { type BarCount, type BarCountTone, STATUS_TONE, useMinute } from "@repo/ui";
import { useMemo } from "react";
import { useInboxOn } from "../inbox-on.js";
import { useTaskListRows } from "../task-list-collections.js";
import { useFeedThreads } from "../tasks/use-feed-threads.js";
import { useInboxTaskHoldings, useInboxWaitingTasks } from "../tasks/use-inbox-slices.js";
import { useTasklessInboxGroups } from "../tasks/use-taskless-inbox-groups.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useListedInboxGroups } from "../tasks/use-waiting-items.js";
import { selectExperiment, useAppStateSlice } from "../use-app-state.js";
import { useInboxViewChoices } from "./folded-groups.js";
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

export function useWorkspacesWaiting(tasks: SidebarTasksControl): ReadonlyMap<string, number> {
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

const SHOW_TONE = {
  [INBOX_SHOW.NEEDS_ME]: STATUS_TONE.ATTENTION,
  [INBOX_SHOW.OPEN]: STATUS_TONE.ATTENTION,
  [INBOX_SHOW.ALL]: STATUS_TONE.NEUTRAL,
  [INBOX_SHOW.REMINDERS]: STATUS_TONE.NEUTRAL,
} as const satisfies Record<InboxShow, BarCountTone>;

const NO_AGENTS: readonly never[] = [];

export function useInboxViewCount(tasks: SidebarTasksControl): BarCount {
  const now = useMinute();
  const { show, whose } = useInboxViewChoices();
  const { groups } = useListedInboxGroups(tasks);
  const feed = useAppStateSlice(selectExperiment(EXPERIMENT.INBOX_FEED)) === true;
  const { threads } = useFeedThreads(feed ? tasks.me : undefined, tasks.workspace?.id);

  const { groups: taskless } = useTasklessInboxGroups(
    tasks.workspace?.id,
    tasks.agentsCarried,
    tasks.agents.models,
  );

  const me = tasks.me;

  const counted = useMemo(() => {
    const held: readonly InboxGroup<InboxAnyHolder>[] = [...groups, ...taskless];

    if (feed) {
      const entries = inboxFeedEntries({
        groups: held,
        threads,
        agents: NO_AGENTS,
        readerId: me,
        now,
      });

      return feedNeedsYouCount(entries);
    }

    return inboxCounts(inboxAtNow(held, now), me, whose)[show];
  }, [feed, groups, taskless, threads, now, me, whose, show]);

  const value = tasks.signedIn ? counted : 0;

  return useMemo(() => {
    const noun = feed ? NEEDS_YOU.COUNT : INBOX_SHOW_COUNT[show];
    const tone = feed ? STATUS_TONE.ATTENTION : SHOW_TONE[show];

    return { value, noun: value === 1 ? noun.one : noun.many, tone };
  }, [value, show, feed]);
}
