import { repositoryParts } from "@repo/wire";
import { isTaskSettled, TASK_STATUS, type TaskStatus, type TaskSummary } from "./task-wire.js";

export const TASK_GROUPING = {
  REPOSITORY: "repository",
  NONE: "none",
} as const;

export type TaskGrouping = (typeof TASK_GROUPING)[keyof typeof TASK_GROUPING];

export const TASK_ORDER = {
  UPDATED: "updated",
  CREATED: "created",
  NAME: "name",
} as const;

export type TaskOrder = (typeof TASK_ORDER)[keyof typeof TASK_ORDER];

export const ASSIGNED_TO = {
  ME: "me",
  FOLLOWING: "following",
  ANYONE: "anyone",
  MEMBER: "member",
} as const;

export const ASSIGNED_TO_WORDS = {
  HEAD: "Assigned to",
  [ASSIGNED_TO.ME]: "Me",
  [ASSIGNED_TO.FOLLOWING]: "Following",
  [ASSIGNED_TO.ANYONE]: "Anyone",
} as const;

export const TASK_LIST_VIEW_WORDS = {
  GROUP_BY: "Group by",
  SHOW_COMPLETED_SUB_TASKS: "Show completed sub-tasks",
} as const;

export const TASK_GROUPING_WORDS = {
  [TASK_GROUPING.REPOSITORY]: "Repository",
  [TASK_GROUPING.NONE]: "None",
} as const satisfies Record<TaskGrouping, string>;

export type AssignedTo =
  | { readonly kind: typeof ASSIGNED_TO.ME }
  | { readonly kind: typeof ASSIGNED_TO.FOLLOWING }
  | { readonly kind: typeof ASSIGNED_TO.ANYONE }
  | { readonly kind: typeof ASSIGNED_TO.MEMBER; readonly userId: string };

export interface TaskListView {
  readonly grouping: TaskGrouping;
  readonly assignedTo: AssignedTo;
  readonly finishedSubTasks: boolean;
}

const TASKS_HEAD_WORDS = {
  [ASSIGNED_TO.ME]: "My tasks",
  [ASSIGNED_TO.FOLLOWING]: "Tasks I follow",
  [ASSIGNED_TO.ANYONE]: "Everyone's tasks",
} as const;

function memberTasksHead(name: string): string {
  return `${name}'s tasks`;
}

export function tasksHeadOf(
  assignedTo: AssignedTo,
  shared: boolean,
  readerId: string | undefined,
  nameOf: (userId: string) => string,
): string {
  if (!shared) return TASKS_HEAD_WORDS[ASSIGNED_TO.ME];

  if (assignedTo.kind !== ASSIGNED_TO.MEMBER) return TASKS_HEAD_WORDS[assignedTo.kind];

  if (assignedTo.userId === readerId) return TASKS_HEAD_WORDS[ASSIGNED_TO.ME];

  return memberTasksHead(nameOf(assignedTo.userId));
}

const SHOWN_STATUSES: readonly TaskStatus[] = [TASK_STATUS.TODO, TASK_STATUS.IN_PROGRESS];

export const DEFAULT_TASK_LIST_VIEW: TaskListView = {
  grouping: TASK_GROUPING.REPOSITORY,
  assignedTo: { kind: ASSIGNED_TO.ME },
  finishedSubTasks: false,
};

export interface RepositoryGroup {
  readonly repository: string | null;
  readonly tasks: readonly TaskSummary[];
}

function creatorIdOf(task: TaskSummary): string | undefined {
  return task.createdBy?.userId ?? task.ownerId;
}

export function taskUnreadAt(task: Pick<TaskSummary, "createdAt" | "agents">): number {
  return Math.max(task.createdAt, task.agents?.activityAt ?? 0);
}

function taskActivityAt(task: Pick<TaskSummary, "createdAt" | "completedAt" | "agents">): number {
  return Math.max(taskUnreadAt(task), task.completedAt ?? 0);
}

export function taskTime(task: TaskSummary, order: TaskOrder): number {
  if (order === TASK_ORDER.CREATED) return task.createdAt;

  return taskActivityAt(task);
}

function activityTime(task: TaskSummary): number {
  return taskTime(task, TASK_ORDER.UPDATED);
}

export function orderTasks(tasks: readonly TaskSummary[]): TaskSummary[] {
  return tasks.toSorted((a, b) => activityTime(b) - activityTime(a));
}

function grouped<K>(
  tasks: readonly TaskSummary[],
  keyOf: (task: TaskSummary) => K,
): Map<K, TaskSummary[]> {
  const groups = new Map<K, TaskSummary[]>();

  for (const task of tasks) {
    const key = keyOf(task);
    const group = groups.get(key);

    if (group === undefined) groups.set(key, [task]);
    else group.push(task);
  }

  return groups;
}

function latest(tasks: readonly TaskSummary[]): number {
  const [first] = tasks;

  return first === undefined ? 0 : activityTime(first);
}

export const NO_REPOSITORY = "No repository";

export const CHOOSE_REPOSITORY = "Choose a repository";

export const CHANGE_REPOSITORY = "Change repository";

function nameOf(repository: string): string {
  return repositoryParts(repository).repo;
}

function repositoryGroups(ordered: readonly TaskSummary[]): readonly RepositoryGroup[] {
  const groups = [...grouped(ordered, (task) => task.repository)].map(([repository, members]) => ({
    repository,
    tasks: members,
  }));

  return groups.sort((a, b) => {
    if (a.repository === null || b.repository === null) {
      return Number(a.repository === null) - Number(b.repository === null);
    }

    return latest(b.tasks) - latest(a.tasks);
  });
}

export function repositoryHeadingsDrawn(groups: readonly RepositoryGroup[]): boolean {
  return groups.length > 1;
}

export function repositoryLabel(
  repository: string,
  groups: readonly Pick<RepositoryGroup, "repository">[],
): string {
  const name = nameOf(repository);

  const shared = groups.some(
    (group) =>
      group.repository !== null &&
      group.repository !== repository &&
      nameOf(group.repository) === name,
  );

  return shared ? repository : name;
}

export function createdByOnly(
  tasks: readonly TaskSummary[],
  createdBy: string | undefined,
): readonly TaskSummary[] {
  return createdBy === undefined ? tasks : tasks.filter((task) => creatorIdOf(task) === createdBy);
}

function followedBy(task: TaskSummary, readerId: string | undefined): boolean {
  return (
    readerId !== undefined &&
    task.followers?.some((follower) => follower.userId === readerId) === true
  );
}

export function tasksAssignedTo(
  tasks: readonly TaskSummary[],
  assignedTo: AssignedTo,
  readerId: string | undefined,
): readonly TaskSummary[] {
  switch (assignedTo.kind) {
    case ASSIGNED_TO.ANYONE:
      return tasks;
    case ASSIGNED_TO.MEMBER:
      return tasks.filter((task) => task.assignee?.userId === assignedTo.userId);
    case ASSIGNED_TO.FOLLOWING:
      if (readerId === undefined) return tasks;

      return tasks.filter((task) => followedBy(task, readerId));
    case ASSIGNED_TO.ME:
      if (readerId === undefined) return tasks;

      return tasks.filter((task) => task.assignee?.userId === readerId);
  }
}

export function followingTasks(
  free: readonly TaskSummary[],
  listed: readonly TaskSummary[],
  readerId: string | undefined,
): readonly TaskSummary[] {
  const held = new Set(listed.map((task) => task.id));

  return orderTasks(
    free.filter((task) => !held.has(task.id) && followedBy(task, readerId) && taskListed(task)),
  );
}

function taskInStatuses(task: TaskSummary, statuses: readonly TaskStatus[]): boolean {
  const status = task.status;

  return status === undefined || statuses.includes(status);
}

export function taskListed(task: TaskSummary): boolean {
  return taskInStatuses(task, SHOWN_STATUSES);
}

export interface DrawnTaskRow {
  readonly task: TaskSummary;
  readonly depth: number;
  readonly open: boolean | undefined;
}

interface TaskNode {
  readonly task: TaskSummary;
  readonly children: readonly TaskNode[];
}

export type TasksById = Pick<ReadonlyMap<string, TaskSummary>, "get">;

export function tasksById(tasks: readonly TaskSummary[]): TasksById {
  return new Map(tasks.map((task) => [task.id, task]));
}

function heldAncestor(
  task: TaskSummary,
  held: (taskId: string) => boolean,
  every: TasksById,
): string | undefined {
  if (task.pinnedAt !== undefined) return undefined;
  const walked = new Set([task.id]);
  let at = task.parentTaskId;

  while (at !== undefined && !walked.has(at)) {
    if (held(at)) return at;
    walked.add(at);
    at = every.get(at)?.parentTaskId;
  }

  return undefined;
}

function parentIn(
  task: TaskSummary,
  held: ReadonlySet<string>,
  every: TasksById,
): string | undefined {
  return heldAncestor(task, (taskId) => held.has(taskId), every);
}

function taskNodes(tasks: readonly TaskSummary[], every: TasksById): TaskNode[] {
  const held = new Set(tasks.map((task) => task.id));
  const childrenOf = new Map<string, TaskSummary[]>();
  const tops: TaskSummary[] = [];

  for (const task of tasks) {
    const parent = parentIn(task, held, every);

    if (parent === undefined) tops.push(task);
    else childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), task]);
  }

  const reached = new Set<string>();

  const node = (task: TaskSummary): TaskNode => {
    reached.add(task.id);
    const children = childrenOf.get(task.id) ?? [];

    return {
      task,
      children: children.filter((child) => !reached.has(child.id)).map(node),
    };
  };

  const tree = tops.map(node);

  for (const task of tasks) if (!reached.has(task.id)) tree.push(node(task));

  return tree;
}

export function topTasks(tasks: readonly TaskSummary[], every: TasksById): TaskSummary[] {
  return taskNodes(tasks, every).map((node) => node.task);
}

function holdsStanding(node: TaskNode, standing: (task: TaskSummary) => boolean): boolean {
  return standing(node.task) || node.children.some((child) => holdsStanding(child, standing));
}

export function drawnTaskRows(
  tasks: readonly TaskSummary[],
  opened: (taskId: string) => boolean,
  standing: (task: TaskSummary) => boolean,
  every: TasksById,
): DrawnTaskRow[] {
  const drawn: DrawnTaskRow[] = [];

  const draw = (node: TaskNode, depth: number) => {
    const { task, children } = node;
    const open = children.length === 0 ? undefined : opened(task.id);
    drawn.push({ task, depth, open });

    const under =
      open === false ? children.filter((child) => holdsStanding(child, standing)) : children;

    for (const child of under) draw(child, depth + 1);
  };

  for (const node of taskNodes(tasks, every)) draw(node, 0);

  return drawn;
}

export function homedTaskRows(
  lists: readonly (readonly TaskSummary[])[],
  every: TasksById,
  placed: number,
): TaskSummary[][] {
  const listOf = new Map<string, number>();
  const byId = new Map<string, TaskSummary>();
  lists.forEach((tasks, list) => {
    for (const task of tasks) {
      if (listOf.has(task.id)) continue;
      listOf.set(task.id, list);
      byId.set(task.id, task);
    }
  });
  const held = (taskId: string) => listOf.has(taskId);
  const putByHand = (taskId: string) => (listOf.get(taskId) ?? placed) < placed;

  const homeOf = (task: TaskSummary): number | undefined => {
    const walked = new Set([task.id]);
    let at = task;
    let above = heldAncestor(at, held, every);

    while (above !== undefined && !walked.has(above) && !putByHand(at.id)) {
      walked.add(above);
      at = byId.get(above) ?? at;
      above = heldAncestor(at, held, every);
    }

    return listOf.get(at.id);
  };

  const homed = lists.map((tasks) => tasks.map((task) => ({ task, home: homeOf(task) })));

  return lists.map((_, list) => [
    ...(homed[list] ?? []).flatMap(({ task, home }) => (home === list ? [task] : [])),
    ...homed.flatMap((tasks, from) =>
      from === list ? [] : tasks.flatMap(({ task, home }) => (home === list ? [task] : [])),
    ),
  ]);
}

function standsUnderParent(task: TaskSummary): task is TaskSummary & { parentTaskId: string } {
  return (
    task.pinnedAt === undefined && task.parentTaskId !== undefined && task.parentTaskId !== task.id
  );
}

export function withSubTasks(
  lists: readonly (readonly TaskSummary[])[],
  pool: readonly TaskSummary[],
  finishedShown: boolean,
): TaskSummary[][] {
  const listOf = new Map<string, number>();
  lists.forEach((tasks, list) => {
    for (const task of tasks) listOf.set(task.id, list);
  });
  const added = lists.map((): TaskSummary[] => []);

  let waiting = pool.filter(
    (task) =>
      !listOf.has(task.id) && standsUnderParent(task) && (finishedShown || !taskFinished(task)),
  );

  for (let stood = true; stood; ) {
    const next: TaskSummary[] = [];
    stood = false;

    for (const task of waiting) {
      const list = task.parentTaskId === undefined ? undefined : listOf.get(task.parentTaskId);

      if (list === undefined) {
        next.push(task);
        continue;
      }

      listOf.set(task.id, list);
      added[list]?.push(task);
      stood = true;
    }

    waiting = next;
  }

  return lists.map((tasks, list) => [...tasks, ...(added[list] ?? [])]);
}

export interface ChildTaskCount {
  readonly finished: number;
  readonly total: number;
}

export function taskFinished(task: TaskSummary): boolean {
  return isTaskSettled(task.status);
}

export function subTasksOf(
  tasks: readonly TaskSummary[],
  parentId: string,
): readonly TaskSummary[] {
  return tasks
    .filter((task) => task.parentTaskId === parentId && task.id !== parentId)
    .toSorted((one, other) => one.createdAt - other.createdAt);
}

function countBeside(
  held: ChildTaskCount | undefined,
  counted: ChildTaskCount | undefined,
): ChildTaskCount | undefined {
  if (counted === undefined || (held !== undefined && held.total === counted.total)) return held;

  return counted;
}

export function subTaskCount(
  parent: Pick<TaskSummary, "subTasks">,
  subTasks: readonly TaskSummary[],
): ChildTaskCount {
  const held = { finished: subTasks.filter(taskFinished).length, total: subTasks.length };

  return countBeside(held, parent.subTasks) ?? held;
}

export function childTaskCounts(
  tasks: readonly TaskSummary[],
): ReadonlyMap<string, ChildTaskCount> {
  const held = new Map<string, ChildTaskCount>();

  for (const task of tasks) {
    const { id, parentTaskId } = task;

    if (parentTaskId === undefined || parentTaskId === id) continue;
    const was = held.get(parentTaskId) ?? { finished: 0, total: 0 };
    held.set(parentTaskId, {
      finished: was.finished + (taskFinished(task) ? 1 : 0),
      total: was.total + 1,
    });
  }

  return servedCounts(tasks, held);
}

export function unheldSubTaskParents(tasks: readonly TaskSummary[]): readonly string[] {
  const held = new Map<string, number>();

  for (const { id, parentTaskId } of tasks) {
    if (parentTaskId === undefined || parentTaskId === id) continue;
    held.set(parentTaskId, (held.get(parentTaskId) ?? 0) + 1);
  }

  return tasks.flatMap(({ id, parentTaskId, status, subTasks }) =>
    subTasks !== undefined &&
    (held.get(id) ?? 0) < subTasks.total &&
    (!isTaskSettled(status) || parentTaskId !== undefined)
      ? [id]
      : [],
  );
}

function servedCounts(
  parents: readonly { readonly id: string; readonly subTasks?: ChildTaskCount | undefined }[],
  held: ReadonlyMap<string, ChildTaskCount>,
): ReadonlyMap<string, ChildTaskCount> {
  const counts = new Map(held);

  for (const { id, subTasks } of parents) {
    const count = countBeside(held.get(id), subTasks);

    if (count !== undefined) counts.set(id, count);
  }

  return counts;
}

export type TaskSections =
  | {
      readonly grouping: typeof TASK_GROUPING.REPOSITORY;
      readonly groups: readonly RepositoryGroup[];
    }
  | { readonly grouping: typeof TASK_GROUPING.NONE; readonly tasks: readonly TaskSummary[] };

export function taskSections(
  ordered: readonly TaskSummary[],
  grouping: TaskSections["grouping"],
  pinnedRepositories: readonly string[],
): TaskSections {
  if (grouping === TASK_GROUPING.NONE) {
    return { grouping, tasks: ordered };
  }

  const grouped = repositoryGroups(ordered);

  const pinnedAt = (group: RepositoryGroup) =>
    group.repository === null ? -1 : pinnedRepositories.indexOf(group.repository);

  return {
    grouping,
    groups: [
      ...grouped.filter((group) => pinnedAt(group) >= 0).sort((a, b) => pinnedAt(a) - pinnedAt(b)),
      ...grouped.filter((group) => pinnedAt(group) < 0),
    ],
  };
}
