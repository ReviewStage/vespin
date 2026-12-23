import { Schema } from "effect";
import { inPinOrder } from "./pin-order.js";
import { readsUnread } from "./read-mark.js";
import { matchesTokens } from "./search-tokens.js";
import {
  pullRequestsOfTask,
  type TaskAgentsStatus,
  taskAgentsStatus,
} from "./task-agents-model.js";
import {
  ASSIGNED_TO,
  DEFAULT_TASK_LIST_VIEW,
  type DrawnTaskRow,
  drawnTaskRows,
  followingTasks,
  homedTaskRows,
  orderTasks,
  repositoryHeadingsDrawn,
  repositoryLabel,
  TASK_GROUPING,
  TASK_ORDER,
  type TaskListView,
  taskListed,
  taskSections,
  tasksAssignedTo,
  tasksById,
  taskTime,
  taskUnreadAt,
  withSubTasks,
} from "./task-list-model.js";
import type { TaskSection } from "./task-section-wire.js";
import { NO_TASK_SECTIONS, sectionedTasks, sectionWithoutSettled } from "./task-sections-model.js";
import type { TaskSummary } from "./task-wire.js";
import type { TaskListParts, TasksView } from "./tasks-view.js";
import { taskKey } from "./workspace-key.js";

const PINNED_HEAD = "Pinned";

const FOLLOWING_HEAD = "Following";

export const TASK_TREE_GROUP = {
  PINNED: "pinned",
  FOLLOWING: "following",
  SECTION: "section",
  REPOSITORY: "repository",
  ALL: "all",
} as const;

type TaskTreeGroupKind = (typeof TASK_TREE_GROUP)[keyof typeof TASK_TREE_GROUP];

export const NO_REPOSITORY_KEY = "";

export interface TaskTreeGroup {
  readonly kind: TaskTreeGroupKind;
  readonly key: string;
  readonly title: string | undefined;
  readonly rows: readonly DrawnTaskRow[];
  readonly icon?: TaskSection["icon"];
}

export interface TaskTree {
  readonly pinned: TaskTreeGroup | undefined;
  readonly following: TaskTreeGroup | undefined;
  readonly sections: readonly TaskTreeGroup[];
  readonly tasksHead: string;
  readonly tasks: readonly TaskTreeGroup[];
}

const keptTreeView = Schema.Struct({
  assignedTo: Schema.optionalKey(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.ME) }),
      Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.FOLLOWING) }),
      Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.ANYONE) }),
      Schema.Struct({ kind: Schema.Literal(ASSIGNED_TO.MEMBER), userId: Schema.String }),
    ]),
  ),
  grouping: Schema.optionalKey(Schema.String),
  subTasks: Schema.optionalKey(Schema.Boolean),
});

type KeptTreeView = typeof keptTreeView.Type;

export const keptTreeViewsSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, keptTreeView),
);

export type KeptTreeViews = typeof keptTreeViewsSchema.Type;

export function keptTreeViewMoved(kept: KeptTreeView): TaskListView {
  const offered = Object.values(TASK_GROUPING).find((grouping) => grouping === kept.grouping);

  return {
    grouping: offered ?? DEFAULT_TASK_LIST_VIEW.grouping,
    assignedTo: kept.assignedTo ?? DEFAULT_TASK_LIST_VIEW.assignedTo,
    finishedSubTasks: kept.subTasks ?? DEFAULT_TASK_LIST_VIEW.finishedSubTasks,
  };
}

export interface TaskTreeInput {
  readonly view: {
    readonly tasks: TaskListParts["tasks"];
    readonly taskSections?: TasksView["taskSections"] | undefined;
    readonly repositoryPins?: TasksView["repositoryPins"] | undefined;
  };
  readonly workspaceId: string | undefined;
  readonly readerId: string | undefined;
  readonly noRepository: string;
  readonly tasksHead: string;
  readonly treeView: TaskListView;
}

function workspaceTasks(
  tasks: readonly TaskSummary[],
  workspaceId: string | undefined,
): readonly TaskSummary[] {
  return tasks.filter((task) => workspaceId === undefined || task.workspaceId === workspaceId);
}

const ALL_OPEN = () => true;

const NONE_STANDING = () => false;

function viewGroups(
  rest: readonly TaskSummary[],
  input: TaskTreeInput,
): readonly { readonly repository: string | null; readonly tasks: readonly TaskSummary[] }[] {
  const grouped = taskSections(
    orderTasks(rest),
    input.treeView.grouping,
    (input.view.repositoryPins ?? []).map((pin) => pin.repository),
  );

  return grouped.grouping === TASK_GROUPING.REPOSITORY
    ? grouped.groups
    : [{ repository: null, tasks: grouped.tasks }];
}

export function pinnedTreeGroup(rows: readonly DrawnTaskRow[]): TaskTreeGroup {
  return { kind: TASK_TREE_GROUP.PINNED, key: TASK_TREE_GROUP.PINNED, title: PINNED_HEAD, rows };
}

export function taskTree(input: TaskTreeInput): TaskTree {
  const { view, workspaceId, readerId, treeView } = input;
  const listed = workspaceTasks(view.tasks, workspaceId);
  const every = tasksById(listed);

  const pinned = inPinOrder(
    listed.filter((task) => task.pinnedAt !== undefined),
    (task) => ({ position: task.pinPosition, at: task.pinnedAt ?? 0 }),
  );

  const free = listed.filter((task) => task.pinnedAt === undefined);
  const sectioned = sectionedTasks(view.taskSections ?? NO_TASK_SECTIONS, workspaceId, free);

  const sections = sectioned.sections.map(sectionWithoutSettled);
  const unplaced = free.filter((task) => !sectioned.taskIds.has(task.id));
  const rest = tasksAssignedTo(unplaced, treeView.assignedTo, readerId).filter(taskListed);
  const followed = followingTasks(unplaced, rest, readerId);
  const groups = viewGroups(rest, input);

  const homed = withSubTasks(
    homedTaskRows(
      [
        pinned,
        ...sections.map((drawn) => drawn.tasks),
        followed,
        ...groups.map((group) => group.tasks),
      ],
      every,
      1 + sections.length,
    ),
    orderTasks(free),
    treeView.finishedSubTasks,
  );

  const drawn = (at: number) => drawnTaskRows(homed[at] ?? [], ALL_OPEN, NONE_STANDING, every);
  const followingRows = drawn(1 + sections.length);

  const homedGroups = groups
    .map((group, at) => ({ ...group, tasks: homed[at + 2 + sections.length] ?? [] }))
    .filter((group) => group.tasks.length > 0);

  const headings =
    treeView.grouping === TASK_GROUPING.REPOSITORY && repositoryHeadingsDrawn(homedGroups);

  return {
    pinned: pinned.length === 0 ? undefined : pinnedTreeGroup(drawn(0)),
    following:
      followingRows.length === 0
        ? undefined
        : {
            kind: TASK_TREE_GROUP.FOLLOWING,
            key: TASK_TREE_GROUP.FOLLOWING,
            title: FOLLOWING_HEAD,
            rows: followingRows,
          },
    sections: sections.map((section, at) => ({
      kind: TASK_TREE_GROUP.SECTION,
      key: section.section.id,
      title: section.section.title,
      icon: section.section.icon,
      rows: drawn(at + 1),
    })),
    tasksHead: input.tasksHead,
    tasks: homedGroups.map((group) => ({
      kind:
        treeView.grouping === TASK_GROUPING.REPOSITORY
          ? TASK_TREE_GROUP.REPOSITORY
          : TASK_TREE_GROUP.ALL,
      key: group.repository ?? NO_REPOSITORY_KEY,
      title: !headings
        ? undefined
        : group.repository === null
          ? input.noRepository
          : repositoryLabel(group.repository, homedGroups),
      rows: drawnTaskRows(group.tasks, ALL_OPEN, NONE_STANDING, every),
    })),
  };
}

export function searchedTasks(input: {
  readonly tasks: readonly TaskSummary[];
  readonly workspaceId: string | undefined;
  readonly workspaceName: string | undefined;
  readonly tokens: readonly string[];
}): readonly TaskSummary[] {
  const { tokens, workspaceName } = input;

  if (tokens.length === 0) return [];

  const found = workspaceTasks(input.tasks, input.workspaceId).filter((task) =>
    matchesTokens(
      [
        task.name,
        task.repository ?? "",
        workspaceName === undefined || task.number === undefined
          ? ""
          : taskKey(workspaceName, task.number),
      ],
      tokens,
    ),
  );

  return orderTasks(found);
}

export interface TaskRowLook {
  readonly unread: boolean;
  readonly waiting: number;
  readonly agents: TaskAgentsStatus;
  readonly at: number;
}

export function taskReadsUnread(task: TaskSummary): boolean {
  return readsUnread(task, taskUnreadAt(task));
}

export function taskRowLook(
  task: TaskSummary,
  waiting: number,
  taskPullRequests: TaskListParts["taskPullRequests"],
): TaskRowLook {
  const at = taskTime(task, TASK_ORDER.UPDATED);

  return {
    unread: taskReadsUnread(task),
    waiting,
    agents: taskAgentsStatus(task.agents, pullRequestsOfTask(taskPullRequests, task.id)),
    at,
  };
}

export const TASK_ROW_FACE = {
  PERSON: "person",
  NOBODY: "nobody",
} as const;

export type TaskRowFace =
  | { readonly kind: typeof TASK_ROW_FACE.PERSON; readonly userId: string; readonly name: string }
  | { readonly kind: typeof TASK_ROW_FACE.NOBODY };

export function taskRowFace(
  task: TaskSummary,
  readerId: string | undefined,
  memberCount: number | undefined,
): TaskRowFace | undefined {
  const { assignee } = task;

  if (assignee === undefined)
    return memberCount !== undefined && memberCount > 1
      ? { kind: TASK_ROW_FACE.NOBODY }
      : undefined;

  if (assignee.userId === readerId) return undefined;

  return { kind: TASK_ROW_FACE.PERSON, userId: assignee.userId, name: assignee.name };
}

export interface VisibleTaskRow {
  readonly row: DrawnTaskRow;
  readonly hasChildren: boolean;
  readonly open: boolean;
}

export function visibleTaskRows(
  rows: TaskTreeGroup["rows"],
  opened: ReadonlySet<string>,
): readonly VisibleTaskRow[] {
  const visible: VisibleTaskRow[] = [];
  let foldedDepth: number | undefined;

  for (const [index, row] of rows.entries()) {
    if (foldedDepth !== undefined && row.depth > foldedDepth) continue;

    const hasChildren = (rows[index + 1]?.depth ?? row.depth) > row.depth;
    const open = hasChildren && opened.has(row.task.id);
    visible.push({ row, hasChildren, open });
    foldedDepth = hasChildren && !open ? row.depth : undefined;
  }

  return visible;
}
