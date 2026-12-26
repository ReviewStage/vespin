import { encodedPath, GITHUB_ORIGIN } from "./link-grammar.js";
import { PRODUCT_NAME } from "./product-name.js";
import { TASK_STATUS_WORDS } from "./task-standing-words.js";
import { TASK_STATUS, type Task, type TaskStatus, type TaskSummary } from "./task-wire.js";
import {
  type HeldTask,
  type RepositoryCallFailure,
  type StartCallFailure,
  TASK_CALL_FAILURE,
  TASK_PARENT_FAILURE,
  type TasksView,
} from "./tasks-view.js";
import { IRREVERSIBLE_WORDS } from "./words.js";
import type { Workspace } from "./workspace-wire.js";

const RECENT_REPOSITORY_LIMIT = 5;

export const TASKS_PAGE = {
  HOME: "home",
  TASK: "task",
} as const;

export type TasksPage = (typeof TASKS_PAGE)[keyof typeof TASKS_PAGE];

export function tasksPage(view: Pick<TasksView, "activeTaskId">): TasksPage {
  return view.activeTaskId === undefined ? TASKS_PAGE.HOME : TASKS_PAGE.TASK;
}

export const TASK_REGION = {
  NONE: "none",
  READING: "reading",
  READY: "ready",
  FAILED: "failed",
  MISSING: "missing",
} as const;

export type TaskRegion =
  | { readonly kind: typeof TASK_REGION.NONE }
  | { readonly kind: typeof TASK_REGION.READING }
  | { readonly kind: typeof TASK_REGION.READY; readonly task: Task }
  | { readonly kind: typeof TASK_REGION.FAILED }
  | { readonly kind: typeof TASK_REGION.MISSING };

export interface HeldDocumentRead {
  readonly rows?: HeldTask | undefined;
  readonly failed?: boolean;
}

export function documentRegion(
  view: { readonly activeTaskId?: string | undefined },
  held: HeldDocumentRead | undefined,
): TaskRegion {
  const { activeTaskId } = view;

  if (activeTaskId === undefined) return { kind: TASK_REGION.NONE };
  const rows = held?.rows;

  if (rows !== undefined && !("task" in rows)) return { kind: TASK_REGION.MISSING };

  if (rows !== undefined && rows.task.id === activeTaskId) {
    return { kind: TASK_REGION.READY, task: rows.task };
  }

  if (rows === undefined && held?.failed === true) return { kind: TASK_REGION.FAILED };

  return { kind: TASK_REGION.READING };
}

export function taskAsListed(task: Task, listed: TaskSummary | undefined): Task {
  if (listed === undefined) return task;
  const { agents: _agents, ...row } = listed;
  const { updatedAt, description, fileTypes, agentEdits, lastEdit, sectionEdits } = task;
  const { blockedBy, blocks } = task;

  return {
    ...row,
    updatedAt,
    description,
    ...(fileTypes === undefined ? undefined : { fileTypes }),
    ...(agentEdits === undefined ? undefined : { agentEdits }),
    ...(lastEdit === undefined ? undefined : { lastEdit }),
    ...(sectionEdits === undefined ? undefined : { sectionEdits }),
    ...(row.blockedBy === undefined && blockedBy !== undefined ? { blockedBy } : undefined),
    ...(row.blocks === undefined && blocks !== undefined ? { blocks } : undefined),
  };
}

export function recentRepositories(tasks: readonly Pick<TaskSummary, "repository">[]): string[] {
  const recent: string[] = [];

  for (const task of tasks) {
    const { repository } = task;

    if (repository !== null && !recent.includes(repository)) recent.push(repository);

    if (recent.length === RECENT_REPOSITORY_LIMIT) break;
  }

  return recent;
}

export function workspaceReaches(
  workspace: Pick<Workspace, "github">,
  repository: string,
): boolean {
  const { github } = workspace;
  const [owner] = repository.split("/");

  return github != null && github.active && github.login.toLowerCase() === owner?.toLowerCase();
}

export function strandedTaskHome(
  task: Pick<TaskSummary, "workspaceId" | "repository">,
  workspaces: readonly Workspace[],
): Workspace | undefined {
  const { repository } = task;

  if (repository === null) return undefined;
  const own = workspaces.find((workspace) => workspace.id === task.workspaceId);

  if (own === undefined || workspaceReaches(own, repository)) return undefined;

  return workspaces.find(
    (workspace) => workspace.id !== task.workspaceId && workspaceReaches(workspace, repository),
  );
}

export function repositoryPageUrl(repository: string): string {
  return `${GITHUB_ORIGIN}/${encodedPath(repository)}`;
}

export function githubAccountPageUrl(login: string): string {
  return `${GITHUB_ORIGIN}/${encodeURIComponent(login)}`;
}

export function githubAccountPictureUrl(login: string): string {
  return `https://github.com/${encodeURIComponent(login)}.png?size=32`;
}

export function repositoryOwnerPictureUrl(repository: string): string {
  return githubAccountPictureUrl(repository.slice(0, repository.indexOf("/")));
}

const START_FAILED_NOTE = "Could not connect. Check your internet connection.";

const REPOSITORY_FAILURE_NOTES = {
  [TASK_CALL_FAILURE.UNANSWERED]: START_FAILED_NOTE,
  [TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]: `${PRODUCT_NAME} cannot see that repository on GitHub. Choose which repositories ${PRODUCT_NAME} can see.`,
} as const satisfies Record<RepositoryCallFailure, string>;

const REPOSITORY_CHANGE_FAILURE_NOTES = {
  [TASK_CALL_FAILURE.UNANSWERED]:
    "Could not connect. Check your internet connection and try again.",
  [TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]: `${PRODUCT_NAME} cannot see that repository on GitHub. Choose which repositories ${PRODUCT_NAME} can see, then try again.`,
} as const satisfies Record<RepositoryCallFailure, string>;

export function repositoryFailureNote(failure: RepositoryCallFailure): string {
  return REPOSITORY_FAILURE_NOTES[failure];
}

export function repositoryChangeFailureNote(failure: RepositoryCallFailure): string {
  return REPOSITORY_CHANGE_FAILURE_NOTES[failure];
}

const DEVICE_START_FAILED_NOTE =
  "That device can't take this task's agents right now. Choose another, or Cloud.";

const RELATION_START_FAILED_NOTE =
  "That workspace or task is gone, or you're no longer a member of the workspace.";

const TREE_REPOSITORY_START_FAILED_NOTE =
  "A task works in its tree's repository, so the two must share one.";

const PARENT_HELD_START_FAILED_NOTE = "That task already has a parent. Choose another relation.";

export function startFailureNote(failure: StartCallFailure): string {
  switch (failure) {
    case TASK_CALL_FAILURE.NOT_FOUND:
      return RELATION_START_FAILED_NOTE;
    case TASK_CALL_FAILURE.LOCAL_AGENT_REFUSED:
      return DEVICE_START_FAILED_NOTE;
    case TASK_PARENT_FAILURE.REPOSITORY_DIFFERS:
      return TREE_REPOSITORY_START_FAILED_NOTE;
    case TASK_PARENT_FAILURE.HELD:
      return PARENT_HELD_START_FAILED_NOTE;
    default:
      return repositoryFailureNote(failure);
  }
}

export const RENAME_FAILED_NOTE = "The task could not be renamed. Try again.";

export const DELETE_FAILED_NOTE = "The task could not be deleted. Try again.";

export const PRIORITY_FAILED_NOTE = "The priority could not be changed. Try again.";

export const ASSIGNEE_FAILED_NOTE = "The task could not be assigned. Try again.";

export type TaskNames = ReadonlyMap<string, string>;

export function renamedTask<Named extends { id: string; name: string }>(
  task: Named,
  renames: TaskNames,
): Named {
  const name = renames.get(task.id);

  return name === undefined ? task : { ...task, name };
}

export function renamedTasks<Named extends { id: string; name: string }>(
  tasks: readonly Named[],
  renames: TaskNames,
): readonly Named[] {
  return renames.size === 0 ? tasks : tasks.map((task) => renamedTask(task, renames));
}

export function renamedRegion(region: TaskRegion, renames: TaskNames): TaskRegion {
  if (region.kind !== TASK_REGION.READY) return region;
  const task = renamedTask(region.task, renames);

  return task === region.task ? region : { ...region, task };
}

export const TASK_MARK = {
  PIN: "pin",
  UNPIN: "unpin",
} as const;

export type TaskMark = (typeof TASK_MARK)[keyof typeof TASK_MARK];

export const MARK_FAILED_NOTES = {
  [TASK_MARK.PIN]: "Couldn't pin the task.",
  [TASK_MARK.UNPIN]: "Couldn't unpin the task.",
} as const satisfies Record<TaskMark, string>;

export const SETTLED_STATUS = {
  DONE: TASK_STATUS.DONE,
  CANCELED: TASK_STATUS.CANCELED,
} as const;

export type SettledStatus = (typeof SETTLED_STATUS)[keyof typeof SETTLED_STATUS];

export interface StopAgentsWords {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
}

const STOP_AGENTS = {
  body: "Agents are still running. This will stop them and any work they're in the middle of doing.",
  verb: "Stop agents",
} as const;

const STOP_RUNNING_AGENT = {
  body: "An agent is still running. This will stop it and any work it's in the middle of doing.",
  verb: "Stop agent",
} as const;

const STOP_AGENT = {
  body: "This agent is still running. Archiving stops it and any work it's in the middle of.",
  verb: "Stop agent",
} as const;

const SETTLE_STOP_TITLES = {
  [SETTLED_STATUS.DONE]: "Mark as Done?",
  [SETTLED_STATUS.CANCELED]: "Mark as Canceled?",
} as const satisfies Record<SettledStatus, string>;

export function settleStopWords(status: SettledStatus, working: number): StopAgentsWords {
  return {
    title: SETTLE_STOP_TITLES[status],
    ...(working === 1 ? STOP_RUNNING_AGENT : STOP_AGENTS),
  };
}

export function keptStatusWords(status: TaskStatus): StopAgentsWords {
  const named = TASK_STATUS_WORDS[status];

  return {
    title: `Mark as ${named}?`,
    body: "Your tasks haven't refreshed yet, so this one may have changed since you last saw it.",
    verb: `Mark as ${named}`,
  };
}

export function archiveStopWords(several: boolean): StopAgentsWords {
  return several
    ? { title: "Archive agents?", ...STOP_AGENTS }
    : { title: "Archive agent?", ...STOP_AGENT };
}

export function deleteTaskWords(task: Pick<TaskSummary, "status"> | undefined): StopAgentsWords {
  const lost = IRREVERSIBLE_WORDS;

  const settled =
    task !== undefined &&
    (!settleOffered(task, SETTLED_STATUS.DONE) || !settleOffered(task, SETTLED_STATUS.CANCELED));

  return {
    title: "Permanently delete task?",
    body: settled ? lost : `${lost} To keep it out of the way instead, mark it done.`,
    verb: "Permanently delete task",
  };
}

export interface TasksOpened {
  readonly taskCount: number | undefined;
  readonly workspace: string | undefined;
}

export function tasksOpenedLine({ taskCount, workspace }: TasksOpened): string | undefined {
  if (taskCount === 0) return undefined;

  const tasks =
    taskCount === undefined ? "tasks" : taskCount === 1 ? "1 task" : `${taskCount} tasks`;

  return `Its ${tasks} will be visible to everyone ${workspace === undefined ? "in the workspace" : `at ${workspace}`}.`;
}

export function deleteAgentWords(
  name: string,
  archived: boolean,
  opened?: TasksOpened,
): StopAgentsWords {
  const line = opened === undefined ? undefined : tasksOpenedLine(opened);

  const lost = [`“${name}” and its transcript will be deleted.`, line, IRREVERSIBLE_WORDS]
    .filter((each) => each !== undefined)
    .join(" ");

  return {
    title: "Permanently delete agent?",
    body: archived ? lost : `${lost} To keep it out of the way instead, archive it.`,
    verb: "Permanently delete agent",
  };
}

export interface StatusChange {
  readonly taskId: string;
  readonly status: TaskStatus;
}

function standingStatus(task: Pick<TaskSummary, "status">): TaskStatus {
  return task.status ?? TASK_STATUS.TODO;
}

export function settleChanges(
  tasks: readonly Pick<TaskSummary, "id" | "status">[],
  status: TaskStatus,
): readonly StatusChange[] {
  return tasks.flatMap((task) =>
    standingStatus(task) === status ? [] : [{ taskId: task.id, status }],
  );
}

export function settleOffered(task: Pick<TaskSummary, "status">, status: SettledStatus): boolean {
  return standingStatus(task) !== status;
}

const STATUS_NOTES = {
  [TASK_STATUS.BACKLOG]: {
    one: "Moved to Backlog",
    namedBefore: "Moved",
    namedAfter: "to Backlog",
    many: "tasks moved to Backlog",
    failedOne: "Couldn't move the task to Backlog.",
    failedMany: "Couldn't move the tasks to Backlog.",
  },
  [TASK_STATUS.TODO]: {
    one: "Moved to Todo",
    namedBefore: "Moved",
    namedAfter: "to Todo",
    many: "tasks moved to Todo",
    failedOne: "Couldn't move the task to Todo.",
    failedMany: "Couldn't move the tasks to Todo.",
  },
  [TASK_STATUS.IN_PROGRESS]: {
    one: "Moved to In progress",
    namedBefore: "Moved",
    namedAfter: "to In progress",
    many: "tasks moved to In progress",
    failedOne: "Couldn't move the task to In progress.",
    failedMany: "Couldn't move the tasks to In progress.",
  },
  [TASK_STATUS.DONE]: {
    one: "Marked done",
    namedBefore: "Marked",
    namedAfter: "done",
    many: "tasks marked done",
    failedOne: "Couldn't mark the task done.",
    failedMany: "Couldn't mark the tasks done.",
  },
  [TASK_STATUS.CANCELED]: {
    one: "Task canceled",
    namedBefore: "Canceled",
    namedAfter: undefined,
    many: "tasks canceled",
    failedOne: "Couldn't cancel the task.",
    failedMany: "Couldn't cancel the tasks.",
  },
} as const satisfies Record<TaskStatus, Record<string, string | undefined>>;

export function settledNote(status: TaskStatus, landed: number, refused: number): string {
  const notes = STATUS_NOTES[status];
  const kept = landed === 1 ? notes.one : `${landed} ${notes.many}`;

  return refused === 0 ? kept : `${kept}, ${refused} could not be`;
}

export function settledNamedNote(status: TaskStatus) {
  const notes = STATUS_NOTES[status];

  return { before: notes.namedBefore, after: notes.namedAfter };
}

export function settleFailedNote(status: TaskStatus, refused: number): string {
  const notes = STATUS_NOTES[status];

  return refused === 1 ? notes.failedOne : notes.failedMany;
}

export const REPOSITORY_TOP_WORDS = {
  KEEP: "Keep at top",
  STOP: "Stop keeping at top",
} as const;

export const REPOSITORY_PIN_FAILED_NOTES = {
  PIN: "Couldn't pin the repository.",
  UNPIN: "Couldn't unpin the repository.",
} as const;

export const AGENT_PIN_FAILED_NOTES = {
  PIN: "Couldn't pin the agent.",
  UNPIN: "Couldn't unpin the agent.",
} as const;

export const PIN_MOVE_FAILED_NOTE = "Couldn't move the pin.";

export interface PinMove {
  readonly agent: boolean;
  readonly id: string;
  readonly position: string;
}

export interface SidebarTasks {
  readonly pinned: readonly TaskSummary[];
  readonly rest: readonly TaskSummary[];
}

export function sidebarTasks(tasks: readonly TaskSummary[]): SidebarTasks {
  const pinned = tasks
    .filter((task) => task.pinnedAt !== undefined)
    .sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0));

  const rest = tasks.filter((task) => task.pinnedAt === undefined);

  return { pinned, rest };
}
