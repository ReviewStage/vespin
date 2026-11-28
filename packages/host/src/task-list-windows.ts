/**
 * task-list-windows.ts -- what a screen reads of the task list: each window of its tasks and agents a phone's screen shows, named once, and the filter a live query reads it by.
 *
 * A screen never reads the account's task list whole. It names the window it
 * shows: the open work the Tasks tab draws, one task's agents, a person's
 * tasks, the rows a few ids name. A live query reads only that window,
 * through the filter here, so a delivery that moves no row of it tells the
 * screen nothing, and what the screen builds over its rows (the Tasks tab's
 * tree, a person's page) is built over the window rather than the account.
 *
 * The windows are named apart from the rows they filter, so a screen names
 * what it shows and never how the rows are kept: today they are read over
 * the client's copy of the list (`task-list-following.ts`), whose rows are
 * the list as the host drew them (`TaskSummary`, `ListedAgent`).
 *
 * Every filter is written of the comparisons the TanStack DB SQLite
 * persistence runs in SQL (`eq`, `inArray`, `isUndefined`, `not`, `and`,
 * `or`, `gte`), so a window stays as selective on a kept collection as on
 * a collection in memory, and none is a window of the whole account but
 * `TASK_WINDOW.WORKSPACE`, which a search alone reads.
 */

import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { TASK_SETTLED, type TaskSummary } from "@repo/features/task-wire";
import {
  and,
  eq,
  gte,
  type IR,
  inArray,
  isNull,
  isUndefined,
  not,
  or,
  type Ref,
} from "@tanstack/db";

/** A window of the task list's tasks a screen reads. */
export const TASK_WINDOW = {
  /** The open work: every task not settled, and every pinned one, as the Tasks tab's tree stands it. */
  OPEN: "open",
  /** A workspace's tasks not settled, and the tasks the ids name whatever their status, as New task's relations offer them. */
  UNSETTLED: "unsettled",
  /** The direct children of the tasks named, whatever their status. */
  CHILDREN: "children",
  /** The tasks the ids name. */
  IDS: "ids",
  /** The tasks the numbers name, in any workspace, as a link names a task by its number. */
  NUMBERS: "numbers",
  /** A task's page: the task, its sub-tasks, and the tasks it is related to. */
  PAGE: "page",
  /** The tasks a member is assigned to or created. */
  PERSON: "person",
  /** The tasks an agent made. */
  MADE_BY_AGENT: "made-by-agent",
  /** The tasks started at or after an instant, and every one still open, in every workspace: those a list newest started first leads with. */
  RECENT: "recent",
  /** Every task of a workspace, whatever its status: read only while a search is typed, or a sheet picks among them. */
  WORKSPACE: "workspace",
} as const;

/**
 * A window of the task list's tasks (`TASK_WINDOW`); a window that names a
 * workspace and names none reads every workspace's, as a list does before
 * the account's workspaces are read.
 */
export type TaskWindow =
  | { readonly kind: typeof TASK_WINDOW.OPEN; readonly workspaceId: string | undefined }
  | {
      readonly kind: typeof TASK_WINDOW.UNSETTLED;
      readonly workspaceId: string;
      readonly ids: readonly string[];
    }
  | { readonly kind: typeof TASK_WINDOW.CHILDREN; readonly parentIds: readonly string[] }
  | { readonly kind: typeof TASK_WINDOW.IDS; readonly ids: readonly string[] }
  | { readonly kind: typeof TASK_WINDOW.NUMBERS; readonly numbers: readonly number[] }
  | {
      readonly kind: typeof TASK_WINDOW.PAGE;
      readonly taskId: string;
      readonly related: readonly string[];
    }
  | {
      readonly kind: typeof TASK_WINDOW.PERSON;
      readonly workspaceId: string | undefined;
      readonly userId: string;
    }
  | {
      readonly kind: typeof TASK_WINDOW.MADE_BY_AGENT;
      readonly workspaceId: string | undefined;
      readonly agentId: string;
    }
  | { readonly kind: typeof TASK_WINDOW.RECENT; readonly since: number }
  | { readonly kind: typeof TASK_WINDOW.WORKSPACE; readonly workspaceId: string | undefined };

/** A window of the task list's agents a screen reads. */
export const AGENT_WINDOW = {
  /** The agents on the tasks named, the archived among them where it says so. */
  ON_TASKS: "on-tasks",
  /** The agents the ids name. */
  IDS: "ids",
  /** The agents an agent started, none archived. */
  STARTED_BY_AGENT: "started-by-agent",
  /** The agents a member started, none archived. */
  STARTED_BY_MEMBER: "started-by-member",
  /** A workspace's agents, the archived among them where it says so. */
  WORKSPACE: "workspace",
  /** A workspace's Managers, none archived. */
  MANAGERS: "managers",
} as const;

/** A window of the task list's agents (`AGENT_WINDOW`). */
export type AgentWindow =
  | {
      readonly kind: typeof AGENT_WINDOW.ON_TASKS;
      readonly taskIds: readonly string[];
      readonly archived: boolean;
    }
  | { readonly kind: typeof AGENT_WINDOW.IDS; readonly ids: readonly string[] }
  | { readonly kind: typeof AGENT_WINDOW.STARTED_BY_AGENT; readonly agentId: string }
  | {
      readonly kind: typeof AGENT_WINDOW.STARTED_BY_MEMBER;
      readonly workspaceId: string | undefined;
      readonly userId: string;
    }
  | {
      readonly kind: typeof AGENT_WINDOW.WORKSPACE;
      readonly workspaceId: string | undefined;
      readonly archived: boolean;
    }
  | { readonly kind: typeof AGENT_WINDOW.MANAGERS; readonly workspaceId: string };

/** Every row, as a window naming no workspace filters by one. */
const EVERY_ROW: IR.BasicExpression<boolean> = eq(true, true);

/** The rows of `workspaceId`, as `of` filters by it, or every row where it names none. */
function inWorkspace(
  workspaceId: string | undefined,
  of: (workspaceId: string) => IR.BasicExpression<boolean>,
): IR.BasicExpression<boolean> {
  return workspaceId === undefined ? EVERY_ROW : of(workspaceId);
}

/** Whether a task is not settled: none of `TASK_SETTLED`, or no status, as one from a service before statuses. */
function taskOpen(task: Ref<TaskSummary>): IR.BasicExpression<boolean> {
  return or(isUndefined(task.status), not(inArray(task.status, [...TASK_SETTLED])));
}

/** The filter a live query reads `window` of the tasks by, over `task`. */
export function taskWindowWhere(
  task: Ref<TaskSummary>,
  window: TaskWindow,
): IR.BasicExpression<boolean> {
  switch (window.kind) {
    case TASK_WINDOW.OPEN:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        or(taskOpen(task), not(isUndefined(task.pinnedAt))),
      );
    case TASK_WINDOW.UNSETTLED:
      return and(
        eq(task.workspaceId, window.workspaceId),
        window.ids.length === 0
          ? taskOpen(task)
          : or(inArray(task.id, [...window.ids]), taskOpen(task)),
      );
    case TASK_WINDOW.CHILDREN:
      return inArray(task.parentTaskId, [...window.parentIds]);
    case TASK_WINDOW.IDS:
      return inArray(task.id, [...window.ids]);
    case TASK_WINDOW.NUMBERS:
      return inArray(task.number, [...window.numbers]);
    case TASK_WINDOW.PAGE:
      return or(
        eq(task.id, window.taskId),
        eq(task.parentTaskId, window.taskId),
        inArray(task.id, [...window.related]),
      );
    case TASK_WINDOW.PERSON:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        or(
          eq(task.assignee?.userId, window.userId),
          eq(task.createdBy?.userId, window.userId),
          eq(task.ownerId, window.userId),
        ),
      );
    case TASK_WINDOW.MADE_BY_AGENT:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        eq(task.origin?.agentId, window.agentId),
      );
    case TASK_WINDOW.RECENT:
      return or(gte(task.createdAt, window.since), taskOpen(task));
    case TASK_WINDOW.WORKSPACE:
      return inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id));
  }
}

/** The filter a live query reads `window` of the agents by, over `agent`. */
export function agentWindowWhere(
  agent: Ref<ListedAgent>,
  window: AgentWindow,
): IR.BasicExpression<boolean> {
  const unarchived = isUndefined(agent.archivedAt);

  switch (window.kind) {
    case AGENT_WINDOW.ON_TASKS:
      return window.archived
        ? inArray(agent.taskId, [...window.taskIds])
        : and(inArray(agent.taskId, [...window.taskIds]), unarchived);
    case AGENT_WINDOW.IDS:
      return inArray(agent.id, [...window.ids]);
    case AGENT_WINDOW.STARTED_BY_AGENT:
      return and(eq(agent.startedByAgentId, window.agentId), unarchived);
    case AGENT_WINDOW.STARTED_BY_MEMBER:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id)),
        eq(agent.startedBy?.userId, window.userId),
        unarchived,
      );
    case AGENT_WINDOW.WORKSPACE:
      return window.archived
        ? inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id))
        : and(
            inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id)),
            unarchived,
          );
    case AGENT_WINDOW.MANAGERS:
      return and(
        eq(agent.kind, AGENT_KIND.MANAGER),
        isNull(agent.taskId),
        eq(agent.workspaceId, window.workspaceId),
        unarchived,
      );
  }
}
