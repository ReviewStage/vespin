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

/**
 * places-waiting.ts -- what the places that count the Inbox draw from: the
 * sidebar's Inbox row (`desktop-sidebar.tsx`) and a phone's places bar
 * (`mobile-bar.tsx`), which count what the Inbox's chosen view lists, the
 * workspace switcher's count of what waits in each other workspace, and
 * each task's badge on the Tasks page's List and Board, which counts the
 * open threads of that task that wait on the developer, a question or an
 * update not yet opened, as main counts them.
 */

const NO_COUNTS: ReadonlyMap<string, number> = new Map();

/**
 * How many threads wait on the developer on each task main lists, every
 * workspace's: main's count of each task's (`toDo`), a question not
 * answered or an update not yet opened, which the host lowers the moment
 * the reader answers or opens one (`@repo/host`'s `account-inbox-follow.ts`),
 * less its waiting items whose reminder the developer set for after `now`,
 * which the count still holds since main's read cannot read the clock. A
 * teammate's thread and a settled one never count, read or not. Where main
 * carries no count of a task's to do, from a service before it, its open
 * items are counted, as before. A task where none waits is left out.
 */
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

/** How many threads wait on the developer on each task, by task, as main counts them, less those reminded for later; a task where none waits is left out, and every one while signed out. */
export function useTasksWaiting(tasks: TasksControl): ReadonlyMap<string, number> {
  const now = useMinute();
  const holdings = useInboxTaskHoldings();
  const waiting = useInboxWaitingTasks();
  const byTask = useMemo(() => toDoByTask(holdings, waiting, now), [holdings, waiting, now]);

  return tasks.signedIn ? byTask : NO_COUNTS;
}

/**
 * How many threads wait on the developer in each workspace, by the
 * workspace's id, as the Dock counts them across every workspace: each
 * task's items that wait on them (`AppInboxTask`), less those reminded for
 * after `now`, under the workspace the task stands in; and a Manager's, on
 * no task, which main's slice carries under no task, from the threads the
 * Inbox lists of every workspace's agents on no task (`tasklessByWorkspace`,
 * `inboxWaitingAt`), under its agent's workspace. A workspace where none
 * waits is left out.
 */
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

/** How many threads wait on the developer in each workspace (`waitingByWorkspace`), a Manager's among them, which the workspace switcher says beside each other workspace; none while signed out, or while the account keeps no Inbox (`useInboxOn`), since no Inbox stands to open them in. */
export function useWorkspacesWaiting(tasks: SidebarTasksControl): ReadonlyMap<string, number> {
  const now = useMinute();
  const waiting = useInboxWaitingTasks();
  const rows = useTaskListRows();

  // Note that no workspace is named, so every workspace's agents on no task are read, as the Dock counts them.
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

/** Where a scope's count is drawn in the tone of what needs the reader: what waits on them and what they are not done with; everything, or what they put off, is a tally. */
const SHOW_TONE = {
  [INBOX_SHOW.NEEDS_ME]: STATUS_TONE.ATTENTION,
  [INBOX_SHOW.OPEN]: STATUS_TONE.ATTENTION,
  [INBOX_SHOW.ALL]: STATUS_TONE.NEUTRAL,
  [INBOX_SHOW.REMINDERS]: STATUS_TONE.NEUTRAL,
} as const satisfies Record<InboxShow, BarCountTone>;

/** No agent, which the feed's count reads none of, since an agent's failure never needs the reader (`@repo/features/inbox-feed-model`). */
const NO_AGENTS: readonly never[] = [];

/**
 * The Inbox's count as its row and a phone's bar draw it, each in its tone.
 * Where the reader has the Inbox feed on (`EXPERIMENT.INBOX_FEED`), it is how
 * many of the feed's cards need them (`feedNeedsYouCount`), read from the
 * same items and Manager threads the feed draws (`useFeedThreads`), so each
 * card it counts is one the feed marks; else it is how many items
 * the scope the Inbox shows lists, addressed to whom its Addressed to names
 * (`inboxCounts`), so Questions counts what waits on the developer and Open
 * what they are not done with, read with that scope's words and tone; it
 * follows the view as the Inbox's menu changes it. A thread on no task, a
 * Manager's, counts as a task's does, as the Inbox lists it beside them
 * (`use-taskless-inbox-groups.ts`). None while signed out.
 */
export function useInboxViewCount(tasks: SidebarTasksControl): BarCount {
  const now = useMinute();
  const { show, whose } = useInboxViewChoices();
  const { groups } = useListedInboxGroups(tasks);
  const feed = useAppStateSlice(selectExperiment(EXPERIMENT.INBOX_FEED)) === true;
  // Note that the threads are read only while the feed is on, which alone counts them.
  const { threads } = useFeedThreads(feed ? tasks.me : undefined, tasks.workspace?.id);

  const { groups: taskless } = useTasklessInboxGroups(
    tasks.workspace?.id,
    tasks.agentsCarried,
    tasks.agents.models,
  );

  const me = tasks.me;

  // Note that a reminder is weighed on the window's clock, as the Inbox weighs it, so an item comes back within the minute its reminder comes due.
  const counted = useMemo(() => {
    const held: readonly InboxGroup<InboxAnyHolder>[] = [...groups, ...taskless];

    // Note that the feed weighs each reminder itself, so it reads the items before `inboxAtNow`, as the feed does.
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

  // Note that the count stands while it says the same, because the Inbox's row holds while what it is handed does.
  return useMemo(() => {
    const noun = feed ? NEEDS_YOU.COUNT : INBOX_SHOW_COUNT[show];
    const tone = feed ? STATUS_TONE.ATTENTION : SHOW_TONE[show];

    return { value, noun: value === 1 ? noun.one : noun.many, tone };
  }, [value, show, feed]);
}
