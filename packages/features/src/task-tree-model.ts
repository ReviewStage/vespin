/**
 * task-tree-model.ts -- the phone's Tasks list as the panel's sidebar stands it: Pinned, Following, the member's own sections, then the reader's tasks under the sidebar's view, each list's child tasks nested under their parents; the groups a wide window's sidebar lists as places of their own; and the workspace's tasks a search finds.
 *
 * Every piece is the sidebar's own (`task-list-model.ts`,
 * `task-sections-model.ts`, `pin-order.ts`), read under the sidebar's view
 * of the workspace (`TaskListView`), which the account keeps and the phone
 * reads and changes as the sidebar does: whose tasks stand, as Assigned to
 * says, grouped by repository or in one run, the pinned repositories'
 * groups first, with each parent's finished sub-tasks under it or not. Like
 * the sidebar, it stands the work to do and under way (`SHOWN_STATUSES`). A
 * pin or a section is the reader's own choice, which the view's filters
 * never thin, as the sidebar's never do.
 *
 * A view an earlier build kept on the phone, which read the Tasks page's
 * choices, moves up as the sidebar's (`keptTreeViewMoved`): its grouping
 * where the sidebar offers it, its Assigned to, and its sub-tasks shown as
 * the finished sub-tasks shown.
 */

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
  withSubTasks,
} from "./task-list-model.js";
import type { TaskSection } from "./task-section-wire.js";
import { NO_TASK_SECTIONS, sectionedTasks, sectionWithoutSettled } from "./task-sections-model.js";
import type { TaskSummary } from "./task-wire.js";
import type { TaskListParts, TasksView } from "./tasks-view.js";
import { taskKey } from "./workspace-key.js";

/** What heads the reader's pinned tasks, as the sidebar's section is called. */
const PINNED_HEAD = "Pinned";

/** What heads the tasks the reader follows that no other list holds, as the sidebar's group is called. */
const FOLLOWING_HEAD = "Following";

/** What a group of the tree stands for: Pinned, Following, one of the member's sections, a repository under the reader's tasks, or all of them in one where the view groups none. */
export const TASK_TREE_GROUP = {
  PINNED: "pinned",
  FOLLOWING: "following",
  SECTION: "section",
  REPOSITORY: "repository",
  ALL: "all",
} as const;

export type TaskTreeGroupKind = (typeof TASK_TREE_GROUP)[keyof typeof TASK_TREE_GROUP];

/** The key of the repository group holding the tasks with no repository, which no repository's full name can take, and of the one run the view groups none in. */
export const NO_REPOSITORY_KEY = "";

/** One list of the tree: its kind, a key it is told apart by, its heading, and its rows in order, child tasks nested. */
export interface TaskTreeGroup {
  readonly kind: TaskTreeGroupKind;
  /** The group's own id: Pinned's or Following's kind, a section's id, or a repository's full name, none for the tasks with none or the one run. */
  readonly key: string;
  /** What heads it; none for a repository group where the tree draws no repository headings, or the one run. */
  readonly title: string | undefined;
  readonly rows: readonly DrawnTaskRow[];
  /** A section's own icon, where its member gave it one. */
  readonly icon?: TaskSection["icon"];
}

/** The phone's Tasks list: Pinned where anything is pinned, Following where the reader follows a task no other list holds, the member's sections, and the reader's tasks' groups. */
export interface TaskTree {
  readonly pinned: TaskTreeGroup | undefined;
  readonly following: TaskTreeGroup | undefined;
  readonly sections: readonly TaskTreeGroup[];
  /** What heads the tasks no pin or section holds. */
  readonly tasksHead: string;
  readonly tasks: readonly TaskTreeGroup[];
}

/** A view an earlier build kept on the phone, as the Tasks page's choices read: only what the sidebar's view has a place for is read, the rest left behind. */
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

/** A view an earlier build kept on the phone for one workspace. */
type KeptTreeView = typeof keptTreeView.Type;

/** Each workspace's view an earlier build kept on the phone, by the workspace's id, as its `NSUserDefaults` hold the words. */
export const keptTreeViewsSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, keptTreeView),
);

/** Each workspace's view an earlier build kept, by the workspace's id. */
export type KeptTreeViews = typeof keptTreeViewsSchema.Type;

/**
 * The sidebar's view a view an earlier build kept on the phone moves up
 * as: its grouping where the sidebar offers it (Repository or None), else
 * the sidebar's own; its Assigned to, else Me; and whether it stood
 * sub-tasks beside their parents as whether a parent's finished sub-tasks
 * stand under it, the nearest choice the sidebar has, else hidden.
 */
export function keptTreeViewMoved(kept: KeptTreeView): TaskListView {
  const offered = Object.values(TASK_GROUPING).find((grouping) => grouping === kept.grouping);

  return {
    grouping: offered ?? DEFAULT_TASK_LIST_VIEW.grouping,
    assignedTo: kept.assignedTo ?? DEFAULT_TASK_LIST_VIEW.assignedTo,
    finishedSubTasks: kept.subTasks ?? DEFAULT_TASK_LIST_VIEW.finishedSubTasks,
  };
}

/** What the tree is read from: the host's task list, the workspace it is narrowed to, the reader, the sidebar's view, and what the group headings say of no repository. */
export interface TaskTreeInput {
  readonly view: {
    readonly tasks: TaskListParts["tasks"];
    readonly taskSections?: TasksView["taskSections"] | undefined;
    readonly repositoryPins?: TasksView["repositoryPins"] | undefined;
  };
  /** The workspace the phone works in; every listed task while none is known. */
  readonly workspaceId: string | undefined;
  readonly readerId: string | undefined;
  /** What a group of tasks with no repository is headed. */
  readonly noRepository: string;
  /** What heads the tasks no pin or section holds: "My tasks". */
  readonly tasksHead: string;
  /** The sidebar's view of the workspace, which the tasks no pin or section holds stand under. */
  readonly treeView: TaskListView;
}

/** The workspace's tasks; every task while no workspace is known. */
function workspaceTasks(
  tasks: readonly TaskSummary[],
  workspaceId: string | undefined,
): readonly TaskSummary[] {
  return tasks.filter((task) => workspaceId === undefined || task.workspaceId === workspaceId);
}

/** Every task row stands open, since a phone's list folds no parent. */
const ALL_OPEN = () => true;

/** No row is held standing under a fold, since none is folded. */
const NONE_STANDING = () => false;

/** The reader's tasks' groups as the view groups them (`taskSections`): each repository's, or the one run. */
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

/**
 * The tree the phone's Tasks tab draws, as the sidebar draws it under its
 * view: Pinned in the order dragged, Following with the tasks to do and in
 * progress the reader follows that no other list holds (`followingTasks`),
 * each section with its open tasks in its own order, and the rest of the
 * reader's tasks to do and in progress, whose Assigned to says, grouped as
 * the view groups them (`viewGroups`). Each child task moves under its
 * parent wherever a list holds it (`homedTaskRows`), an open one whatever
 * its status or whoever is on it, and a finished one where the view shows
 * them (`withSubTasks`), and nests there, but one pinned or put in a
 * section of its own, which stays where it was put.
 */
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

  // A group whose every task moved under a parent another list holds is left out, as the sidebar leaves it, and the headings read the groups left.
  const homedGroups = groups
    .map((group, at) => ({ ...group, tasks: homed[at + 2 + sections.length] ?? [] }))
    .filter((group) => group.tasks.length > 0);

  const headings =
    treeView.grouping === TASK_GROUPING.REPOSITORY && repositoryHeadingsDrawn(homedGroups);

  return {
    pinned:
      pinned.length === 0
        ? undefined
        : {
            kind: TASK_TREE_GROUP.PINNED,
            key: TASK_TREE_GROUP.PINNED,
            title: PINNED_HEAD,
            rows: drawn(0),
          },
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

/**
 * The workspace's tasks a search finds, whatever their status, newest
 * updated first, as ⌘K finds a task: every word typed in its name, its key
 * (`ACME-42`), or its repository. None for a search of no words.
 */
export function searchedTasks(input: {
  readonly tasks: readonly TaskSummary[];
  readonly workspaceId: string | undefined;
  /** The workspace's name, which a task's key is spelled from. */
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

/** What a task's row says beyond its status and name: whether it reads unread, how many threads of it wait on the reader, what its agents say, and when it last moved. */
export interface TaskRowLook {
  readonly unread: boolean;
  readonly waiting: number;
  readonly agents: TaskAgentsStatus;
  readonly at: number;
}

/** Whether a task reads unread for the reader (`read-mark.ts`): marked so by hand, or changed since they read it through, as its row draws it and Home's Unread gathers it. */
export function taskReadsUnread(task: TaskSummary): boolean {
  return readsUnread(task, taskTime(task, TASK_ORDER.UPDATED));
}

/**
 * A task's row as the sidebar draws it (`SidebarTask`): unread where it was
 * marked so or moved since it was read, how many threads of it wait on the
 * reader, which its needs-you count says, its agents' status with its pull requests, and
 * its newest change, its agents' among them.
 */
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

/** Who a task's row names by face: a person, or no one, drawn as the unassigned mark. */
export const TASK_ROW_FACE = {
  PERSON: "person",
  NOBODY: "nobody",
} as const;

/** A task row's face: the member assigned, or the unassigned mark. */
export type TaskRowFace =
  | { readonly kind: typeof TASK_ROW_FACE.PERSON; readonly userId: string; readonly name: string }
  | { readonly kind: typeof TASK_ROW_FACE.NOBODY };

/**
 * The face a task's row wears, as the panel's sidebar row wears it
 * (`@repo/ui`'s `assigneeFace`): the member it is assigned to where that is
 * someone other than the reader, and the unassigned mark where no one is,
 * but in a workspace of one, where no one else could be on it; a task
 * assigned to the reader wears none.
 */
export function taskRowFace(
  task: TaskSummary,
  readerId: string | undefined,
  soleMember: boolean,
): TaskRowFace | undefined {
  const { assignee } = task;

  if (assignee === undefined) return soleMember ? undefined : { kind: TASK_ROW_FACE.NOBODY };

  if (assignee.userId === readerId) return undefined;

  return { kind: TASK_ROW_FACE.PERSON, userId: assignee.userId, name: assignee.name };
}

/** A row of a group with the rows nested under it, each a branch of its own, as a list folds them under it. */
export interface TaskBranch {
  readonly row: DrawnTaskRow;
  readonly branches: readonly TaskBranch[];
}

/**
 * A group's rows as the phone nests them under SwiftUI's disclosure: each
 * row at the group's top a branch, holding the rows under it, however deep,
 * as branches of its own, in the order the group stands them. Note that a
 * row stands under the nearest row above it that stands shallower.
 */
export function taskBranches(rows: readonly DrawnTaskRow[]): readonly TaskBranch[] {
  const top: { row: DrawnTaskRow; branches: TaskBranch[] }[] = [];
  const path: { row: DrawnTaskRow; branches: TaskBranch[] }[] = [];

  for (const row of rows) {
    while (path.length > 0 && (path.at(-1)?.row.depth ?? 0) >= row.depth) path.pop();
    const branch = { row, branches: [] };
    const parent = path.at(-1);

    if (parent === undefined) top.push(branch);
    else parent.branches.push(branch);
    path.push(branch);
  }

  return top;
}
