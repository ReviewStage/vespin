import { sameTreeRepository } from "./github-repositories-wire.js";
import {
  TASK_RELATION_KIND,
  type Task,
  type TaskRelationKind,
  type TaskSummary,
} from "./task-wire.js";
import {
  type ParentCallFailure,
  type RelationCallFailure,
  TASK_BLOCK_FAILURE,
  TASK_PARENT_FAILURE,
} from "./tasks-view.js";

export const TASK_RELATION_MENU = "Task relation";

export const CHANGE_RELATION = "Change relation";
export const REMOVE_RELATION = "Remove relation";

export const REMOVE_PARENT = "Remove parent";

export const NO_TASKS_MATCH = "No tasks match";

export const TASK_RELATION_ORDER: readonly TaskRelationKind[] = [
  TASK_RELATION_KIND.SUB_TASK,
  TASK_RELATION_KIND.PARENT,
  TASK_RELATION_KIND.BLOCKED_BY,
  TASK_RELATION_KIND.BLOCKS,
];

export const TASK_RELATION_VERBS = {
  [TASK_RELATION_KIND.SUB_TASK]: { choose: "Add sub-task…", head: "Add sub-task" },
  [TASK_RELATION_KIND.PARENT]: { choose: "Set parent…", head: "Set parent" },
  [TASK_RELATION_KIND.BLOCKED_BY]: {
    choose: "Mark as blocked by…",
    head: "Mark as blocked by",
  },
  [TASK_RELATION_KIND.BLOCKS]: { choose: "Mark as blocking…", head: "Mark as blocking" },
} as const satisfies Record<TaskRelationKind, { choose: string; head: string }>;

export const TASK_RELATION_SEARCH = {
  [TASK_RELATION_KIND.SUB_TASK]: {
    find: "Find a task to add as a sub-task",
    create: "New sub-task",
  },
  [TASK_RELATION_KIND.PARENT]: { find: "Find the parent task", create: "New parent task" },
  [TASK_RELATION_KIND.BLOCKED_BY]: {
    find: "Find the task this waits on",
    create: "New blocking task",
  },
  [TASK_RELATION_KIND.BLOCKS]: {
    find: "Find the task that waits on this",
    create: "New blocked task",
  },
} as const satisfies Record<TaskRelationKind, { find: string; create: string }>;

const WHY = {
  [TASK_RELATION_KIND.BLOCKED_BY]: { already: "Already blocks this", loop: "Waits on this task" },
  [TASK_RELATION_KIND.BLOCKS]: { already: "Already waits on this", loop: "This task waits on it" },
  [TASK_RELATION_KIND.SUB_TASK]: { already: "Already a sub-task", loop: "A parent of this task" },
  [TASK_RELATION_KIND.PARENT]: { already: "Already the parent", loop: "A sub-task of this task" },
} as const satisfies Record<TaskRelationKind, { already: string; loop: string }>;

const OTHER_REPOSITORY = "Another repository";

const BLOCK_REFUSED_NOTE = "That relation could not be changed. Try again.";

const BLOCK_CYCLE_NOTE = "That task already waits on this one, so it can't block it too.";

const PARENT_CYCLE_NOTE =
  "That task is already a sub-task of this one, so it can't be its parent too.";

const PARENT_REPOSITORY_NOTE =
  "A sub-task works in its parent's repository, so the two must share one.";

export type TaskRelationSubject = TaskSummary & Pick<Task, "blockedBy" | "blocks">;

function blockKind(kind: TaskRelationKind): boolean {
  return kind === TASK_RELATION_KIND.BLOCKED_BY || kind === TASK_RELATION_KIND.BLOCKS;
}

function ancestors(
  byId: ReadonlyMap<string, TaskSummary>,
  parentId: string | undefined,
): Set<string> {
  const above = new Set<string>();
  let at = parentId;

  while (at !== undefined && !above.has(at)) {
    above.add(at);
    at = byId.get(at)?.parentTaskId;
  }

  return above;
}

export function relationWhyNot(
  task: TaskRelationSubject,
  other: TaskSummary,
  kind: TaskRelationKind,
  byId: ReadonlyMap<string, TaskSummary>,
): string | undefined {
  const blockedBy = task.blockedBy ?? [];
  const blocks = task.blocks ?? [];

  switch (kind) {
    case TASK_RELATION_KIND.BLOCKED_BY:
      if (blockedBy.includes(other.id)) return WHY[kind].already;

      return blocks.includes(other.id) ? WHY[kind].loop : undefined;
    case TASK_RELATION_KIND.BLOCKS:
      if (blocks.includes(other.id)) return WHY[kind].already;

      return blockedBy.includes(other.id) ? WHY[kind].loop : undefined;
    case TASK_RELATION_KIND.SUB_TASK:
      if (other.parentTaskId === task.id) return WHY[kind].already;

      if (ancestors(byId, task.parentTaskId).has(other.id)) return WHY[kind].loop;

      return sameTreeRepository(task.repository, other.repository) ? undefined : OTHER_REPOSITORY;
    case TASK_RELATION_KIND.PARENT:
      if (task.parentTaskId === other.id) return WHY[kind].already;

      if (ancestors(byId, other.parentTaskId).has(task.id)) return WHY[kind].loop;

      return sameTreeRepository(task.repository, other.repository) ? undefined : OTHER_REPOSITORY;
  }
}

export function relationSubject(
  row: TaskSummary,
  opened: Pick<Task, "blockedBy" | "blocks"> | undefined,
  kind: TaskRelationKind,
): TaskRelationSubject | undefined {
  const rowBlocks = row.blockedBy !== undefined && row.blocks !== undefined;

  if (blockKind(kind) && !rowBlocks && opened === undefined) return undefined;
  const blockedBy = row.blockedBy ?? opened?.blockedBy;
  const blocks = row.blocks ?? opened?.blocks;

  return {
    ...row,
    ...(blockedBy === undefined ? undefined : { blockedBy }),
    ...(blocks === undefined ? undefined : { blocks }),
  };
}

export function relationRefusedNote(failure: RelationCallFailure | ParentCallFailure): string {
  switch (failure) {
    case TASK_BLOCK_FAILURE.CYCLE:
      return BLOCK_CYCLE_NOTE;
    case TASK_PARENT_FAILURE.CYCLE:
      return PARENT_CYCLE_NOTE;
    case TASK_PARENT_FAILURE.REPOSITORY_DIFFERS:
      return PARENT_REPOSITORY_NOTE;
    default:
      return BLOCK_REFUSED_NOTE;
  }
}
