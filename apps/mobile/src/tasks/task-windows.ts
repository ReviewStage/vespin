// task-windows.ts -- the one way a screen reads the task list: a window of its tasks or of its agents (`@repo/host/task-list-windows`), and the pull requests of the rows a window holds, each a live query that reads no other row.

import type { ListedAgent } from "@repo/features/agent-wire";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import type { ListedPullRequest, TaskPullRequests, TaskSummary } from "@repo/features/task-wire";
import { type ReadWindow, windowRows } from "@repo/host/read-window";
import {
  type AgentWindow,
  agentWindowWhere,
  TASK_WINDOW,
  type TaskWindow,
  taskWindowWhere,
} from "@repo/host/task-list-windows";
import { inArray } from "@tanstack/react-db";
import { useState } from "react";
import { useTaskListCollections } from "../host/host-provider.js";
import { useWindow } from "../host/use-window.js";

/** No id named, the same array every render, which reads nothing. */
const NO_IDS: readonly string[] = [];

/**
 * The tasks `window` holds, newest started first, as a read state, drawn
 * again only as one of them moves; reading while no window is named, which
 * reads nothing.
 */
export function useTaskWindowRead(window: TaskWindow | undefined): ReadWindow<TaskSummary> {
  const { tasks } = useTaskListCollections();

  return useWindow((q) =>
    window === undefined
      ? undefined
      : q
          .from({ task: tasks })
          .where(({ task }) => taskWindowWhere(task, window))
          .orderBy(({ task }) => task.createdAt, "desc")
          .orderBy(({ task }) => task.id, { direction: "desc", stringSort: "lexical" }),
  );
}

/** The tasks `window` holds, newest started first (`useTaskWindowRead`); none while it reads, or no window is named. */
export function useTaskWindow(window: TaskWindow | undefined): readonly TaskSummary[] {
  return windowRows(useTaskWindowRead(window));
}

/**
 * The agents `window` holds, first started first, as a read state, drawn
 * again only as one of them moves; reading while no window is named.
 */
export function useAgentWindowRead(window: AgentWindow | undefined): ReadWindow<ListedAgent> {
  const { agents } = useTaskListCollections();

  return useWindow((q) =>
    window === undefined
      ? undefined
      : q
          .from({ agent: agents })
          .where(({ agent }) => agentWindowWhere(agent, window))
          .orderBy(({ agent }) => agent.createdAt)
          .orderBy(({ agent }) => agent.id, { stringSort: "lexical" }),
  );
}

/** The agents `window` holds, first started first (`useAgentWindowRead`); none while it reads, or no window is named. */
export function useAgentWindow(window: AgentWindow | undefined): readonly ListedAgent[] {
  return windowRows(useAgentWindowRead(window));
}

/**
 * The tasks a list newest started first leads with, newest started first
 * (`TASK_WINDOW.RECENT`): those started within the live list's window
 * (`TASK_LIVE_WINDOW_MILLIS`) of the instant the reader first drew, and
 * every one still open, as a chip that starts on the newest task's
 * repository reads them; none while `reading` is false.
 */
export function useRecentTasksRead(reading = true): ReadWindow<TaskSummary> {
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);

  return useTaskWindowRead(reading ? { kind: TASK_WINDOW.RECENT, since } : undefined);
}

/** The tasks a list newest started first leads with (`useRecentTasksRead`); none while it reads, or `reading` is false. */
export function useRecentTasks(reading = true): readonly TaskSummary[] {
  return windowRows(useRecentTasksRead(reading));
}

/** The pull requests of the tasks `taskIds` names, in no order; none while none is named. */
export function useTaskPullRequestsOf(taskIds: readonly string[]): readonly TaskPullRequests[] {
  const { taskPullRequests } = useTaskListCollections();
  const ids = taskIds.length === 0 ? NO_IDS : taskIds;

  return windowRows(
    useWindow((q) =>
      ids.length === 0
        ? undefined
        : q
            .from({ listed: taskPullRequests })
            .where(({ listed }) => inArray(listed.taskId, [...ids])),
    ),
  );
}

/** The pull request of each agent `agentIds` names that opened one, in no order; none while none is named. */
export function useAgentPullRequestsOf(agentIds: readonly string[]): readonly ListedPullRequest[] {
  const { agentPullRequests } = useTaskListCollections();
  const ids = agentIds.length === 0 ? NO_IDS : agentIds;

  return windowRows(
    useWindow((q) =>
      ids.length === 0
        ? undefined
        : q
            .from({ listed: agentPullRequests })
            .where(({ listed }) => inArray(listed.agentId, [...ids])),
    ),
  );
}

/** The pull request of each agent on the tasks `taskIds` names that opened one, in no order; none while none is named. */
export function useAgentPullRequestsOnTasks(
  taskIds: readonly string[],
): readonly ListedPullRequest[] {
  const { agentPullRequests } = useTaskListCollections();
  const ids = taskIds.length === 0 ? NO_IDS : taskIds;

  return windowRows(
    useWindow((q) =>
      ids.length === 0
        ? undefined
        : q
            .from({ listed: agentPullRequests })
            .where(({ listed }) => inArray(listed.taskId, [...ids])),
    ),
  );
}
