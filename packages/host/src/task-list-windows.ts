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
 * what it shows and never how the rows are kept: each window is written
 * twice, once over the list as the host drew it (`TaskSummary`,
 * `ListedAgent`), which a client's copy holds (`task-list-following.ts`),
 * and once over the rows the list's statements answer (`PlanRow`,
 * `AgentRow`), which the pool keeps where the platform keeps them on disk
 * (`task-list-kept-rows.ts`), and both filters keep the same tasks and
 * agents.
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
import type { AgentRow, PlanRow } from "./task-list-rows.js";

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
  /** A workspace's live list (`standsLive`, a pinned agent aside): every task not settled, every pinned one, and every one touched at or after an instant. */
  LIVE: "live",
  /**
   * The tasks a search, a picker, or the `@` offer finds among in a
   * workspace: the live list as `LIVE` holds it, and every task read
   * outside it, as the service's search draws the older tasks it finds.
   */
  FOUND: "found",
  /** Every task of a workspace, whatever its status. */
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
  | {
      readonly kind: typeof TASK_WINDOW.LIVE;
      readonly workspaceId: string | undefined;
      readonly since: number;
    }
  | {
      readonly kind: typeof TASK_WINDOW.FOUND;
      readonly workspaceId: string | undefined;
      readonly since: number;
    }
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
    case TASK_WINDOW.LIVE:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        or(taskOpen(task), not(isUndefined(task.pinnedAt)), gte(task.updatedAt, window.since)),
      );
    case TASK_WINDOW.FOUND:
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

/** Whether a plan's row is not settled. */
function planOpen(plan: Ref<PlanRow>): IR.BasicExpression<boolean> {
  return not(inArray(plan.status, [...TASK_SETTLED]));
}

/** The filter a live query reads `window` of the plans' rows by, over `plan`, keeping the tasks `taskWindowWhere` keeps of their summaries. */
export function planWindowWhere(
  plan: Ref<PlanRow>,
  window: TaskWindow,
): IR.BasicExpression<boolean> {
  const workspace = (workspaceId: string | undefined) =>
    inWorkspace(workspaceId, (id) => eq(plan.workspaceId, id));

  switch (window.kind) {
    case TASK_WINDOW.OPEN:
      return and(workspace(window.workspaceId), or(planOpen(plan), not(isNull(plan.pinnedAt))));
    case TASK_WINDOW.UNSETTLED:
      return and(
        eq(plan.workspaceId, window.workspaceId),
        window.ids.length === 0
          ? planOpen(plan)
          : or(inArray(plan.id, [...window.ids]), planOpen(plan)),
      );
    case TASK_WINDOW.CHILDREN:
      return inArray(plan.parentTaskId, [...window.parentIds]);
    case TASK_WINDOW.IDS:
      return inArray(plan.id, [...window.ids]);
    case TASK_WINDOW.NUMBERS:
      return inArray(plan.number, [...window.numbers]);
    case TASK_WINDOW.PAGE:
      return or(
        eq(plan.id, window.taskId),
        eq(plan.parentTaskId, window.taskId),
        inArray(plan.id, [...window.related]),
      );
    case TASK_WINDOW.PERSON:
      return and(
        workspace(window.workspaceId),
        or(eq(plan.assigneeId, window.userId), eq(plan.ownerId, window.userId)),
      );
    case TASK_WINDOW.MADE_BY_AGENT:
      return and(workspace(window.workspaceId), eq(plan.creatorAgentId, window.agentId));
    case TASK_WINDOW.RECENT:
      return or(gte(plan.createdAt, window.since), planOpen(plan));
    case TASK_WINDOW.LIVE:
      return and(
        workspace(window.workspaceId),
        or(planOpen(plan), not(isNull(plan.pinnedAt)), gte(plan.updatedAt, window.since)),
      );
    case TASK_WINDOW.FOUND:
      return planWindowWhere(plan, { ...window, kind: TASK_WINDOW.LIVE });
    case TASK_WINDOW.WORKSPACE:
      return workspace(window.workspaceId);
  }
}

/**
 * The filter a live query reads `window` of the tasks read outside the list
 * by, over `plan`: as `planWindowWhere` reads the kept plans, but the tasks
 * a search finds among, which are every such task of the workspace, since
 * none stands in the live list.
 */
export function coldPlanWindowWhere(
  plan: Ref<PlanRow>,
  window: TaskWindow,
): IR.BasicExpression<boolean> {
  return window.kind === TASK_WINDOW.FOUND
    ? planWindowWhere(plan, { kind: TASK_WINDOW.WORKSPACE, workspaceId: window.workspaceId })
    : planWindowWhere(plan, window);
}

/** The filter a live query reads `window` of the agents' rows by, over `agent`, keeping the agents `agentWindowWhere` keeps of their summaries. */
export function agentRowWindowWhere(
  agent: Ref<AgentRow>,
  window: AgentWindow,
): IR.BasicExpression<boolean> {
  const unarchived = isNull(agent.archivedAt);

  const workspace = (workspaceId: string | undefined) =>
    inWorkspace(workspaceId, (id) => eq(agent.workspaceId, id));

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
      return and(workspace(window.workspaceId), eq(agent.starterId, window.userId), unarchived);
    case AGENT_WINDOW.WORKSPACE:
      return window.archived
        ? workspace(window.workspaceId)
        : and(workspace(window.workspaceId), unarchived);
    case AGENT_WINDOW.MANAGERS:
      return and(
        eq(agent.kind, AGENT_KIND.MANAGER),
        isNull(agent.taskId),
        eq(agent.workspaceId, window.workspaceId),
        unarchived,
      );
  }
}

/** The filter a live query reads the agents started from the agents `agentIds` names by, over `agent`, whose rows name their continuations. */
export function continuingWhere(
  agent: Ref<AgentRow>,
  agentIds: readonly string[],
): IR.BasicExpression<boolean> {
  return inArray(agent.startedFrom?.agentId, [...agentIds]);
}
