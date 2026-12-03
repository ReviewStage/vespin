import { repositoryParts } from "@repo/wire";
import { TASK_ORDER, tasksById, taskTime, topTasks } from "./task-list-model.js";
import {
  DESCRIPTION_ACTOR,
  isTaskSettled,
  TASK_PRIORITY,
  TASK_PRIORITY_ORDER,
  TASK_STATUS,
  TASK_STATUS_ORDER,
  type TaskManagerRef,
  type TaskPriority,
  type TaskStatus,
  type TaskSummary,
} from "./task-wire.js";
import { noMatchWords, TERM } from "./words.js";

/**
 * tasks-page-model.ts -- how the Tasks page filters, groups, orders, and draws the workspace's tasks, in its List and on its Board.
 *
 * The page's view is two halves, as Linear's and Stage's boards hold theirs.
 * The filter says which tasks stand at all: each field, Status, Priority,
 * Assignee, Manager, Creator, Followed by, Made by, and Repository, keeps the values
 * a task must hold one of, and a field with none filters nothing; the
 * fields are and-ed. It is one for
 * both views, since the List and the Board are two looks at the same
 * tasks. The display says how the tasks that stand are laid out: what
 * groups them (the Board's columns), how each group orders them, whether a
 * group with no task still stands, which of the settled, Done and Canceled,
 * stand beside the open work (none, those finished in the past week or
 * month, or all, as Linear's "completed issues" option reads, though a
 * settled status the filter names stands in full), whether a sub-task
 * stands beside its parent or only under it, as Linear's "Sub-issues"
 * option reads, whether the pins and the account's sections
 * lead the List, and which of a task's properties its row or card draws.
 * The List and the Board each keep a display of their own, because a board
 * wants every column in sight and the finished work in its last one, where a
 * list wants the work under way and nothing settled in the way of it.
 *
 * A task from a service before statuses stands as Todo, where a task
 * starts, and one before priorities as No priority, for every filter and
 * group alike; no assignee, no Manager, a creator nobody can be named for,
 * and no repository, are values of their own (`null`) a filter keeps and a
 * group heads. A settled
 * task from a service before it kept when a task was finished counts as
 * finished at its last save (`updatedAt`).
 */

/** The Tasks page's two views: its List, and its Board, which the switch beside its title calls Columns. */
export const TASKS_PAGE_VIEW = {
  LIST: "list",
  BOARD: "board",
} as const;

export type TasksPageView = (typeof TASKS_PAGE_VIEW)[keyof typeof TASKS_PAGE_VIEW];

/** A task's key in a list of tasks: its id. */
export function taskIdOf(task: TaskSummary): string {
  return task.id;
}

/** The fields a filter narrows the tasks by. */
export const TASKS_FILTER_FIELD = {
  STATUS: "status",
  PRIORITY: "priority",
  ASSIGNEE: "assignee",
  MANAGER: "manager",
  CREATOR: "creator",
  FOLLOWER: "follower",
  MADE_BY: "madeBy",
  REPOSITORY: "repository",
} as const;

export type TasksFilterField = (typeof TASKS_FILTER_FIELD)[keyof typeof TASKS_FILTER_FIELD];

/**
 * Which tasks stand: for each field, the values a task must hold one of; a
 * field absent or empty filters nothing. An assignee, a creator, and a
 * follower are an account id, a Manager its agent id, a repository its full
 * name, and `null` the tasks with none named. A task stands under Followed by where any one of
 * its followers is kept.
 */
export interface TasksFilter {
  readonly status?: readonly TaskStatus[];
  readonly priority?: readonly TaskPriority[];
  readonly assignee?: readonly (string | null)[];
  readonly manager?: readonly (string | null)[];
  readonly creator?: readonly (string | null)[];
  readonly follower?: readonly string[];
  readonly madeBy?: readonly TaskMaker[];
  readonly repository?: readonly (string | null)[];
}

/** Who made a task, as the filter's Made by tells them apart: a person by hand, or a coding agent. */
export const TASK_MAKER = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type TaskMaker = (typeof TASK_MAKER)[keyof typeof TASK_MAKER];

/** Every maker, in the order the filter offers them. */
export const TASK_MAKER_ORDER: readonly TaskMaker[] = Object.values(TASK_MAKER);

/** No filter: every task stands. */
export const NO_TASKS_FILTER: TasksFilter = {};

/** What groups the tasks: the List's groups and the Board's columns alike. */
export const TASKS_GROUPING = {
  STATUS: "status",
  PRIORITY: "priority",
  REPOSITORY: "repository",
  ASSIGNEE: "assignee",
  MANAGER: "manager",
  CREATOR: "creator",
  NONE: "none",
} as const;

export type TasksGrouping = (typeof TASKS_GROUPING)[keyof typeof TASKS_GROUPING];

/** What the Board may stand its columns by: a value a dragged card can be sent. */
export const BOARD_GROUPINGS: readonly TasksGrouping[] = [
  TASKS_GROUPING.STATUS,
  TASKS_GROUPING.PRIORITY,
  TASKS_GROUPING.ASSIGNEE,
  TASKS_GROUPING.MANAGER,
];

/** How a group orders its tasks. */
export const TASKS_ORDER = {
  PRIORITY: "priority",
  UPDATED: "updated",
  CREATED: "created",
  NAME: "name",
} as const;

export type TasksOrder = (typeof TASKS_ORDER)[keyof typeof TASKS_ORDER];

/** The properties a row or a card may draw beside a task's name. */
export const TASK_PROPERTY = {
  PRIORITY: "priority",
  KEY: "key",
  STATUS: "status",
  WAITING: "waiting",
  REPOSITORY: "repository",
  ASSIGNEE: "assignee",
  CREATOR: "creator",
  AGENTS: "agents",
  UPDATED: "updated",
} as const;

export type TaskProperty = (typeof TASK_PROPERTY)[keyof typeof TASK_PROPERTY];

/**
 * A column the List draws beside the properties its display chose, which no
 * display turns on or off: how many of a task's sub-tasks are finished. It
 * folds away with the width as the properties do (`LIST_FOLD_ORDER`).
 */
export const LIST_COLUMN = {
  SUB_TASKS: "subTasks",
} as const;

/** A column a List's row has room counted for: a property its display chose, or one of the List's own. */
export type ListColumn = TaskProperty | (typeof LIST_COLUMN)[keyof typeof LIST_COLUMN];

/** Every property, in the order a row draws them and the menu lists them. */
export const TASK_PROPERTY_ORDER: readonly TaskProperty[] = Object.values(TASK_PROPERTY);

/** The properties a Board's card has a place for: every one a row has. */
export const BOARD_PROPERTIES: readonly TaskProperty[] = TASK_PROPERTY_ORDER;

/** Which of the settled tasks, Done and Canceled, stand: none, those finished within the past week or month, or every one. */
export const COMPLETED_WINDOW = {
  NONE: "none",
  PAST_WEEK: "past-week",
  PAST_MONTH: "past-month",
  ALL: "all",
} as const;

export type CompletedWindow = (typeof COMPLETED_WINDOW)[keyof typeof COMPLETED_WINDOW];

/** What a grouping is called, on the Tasks page's Group by and the iPhone's alike. */
export const TASKS_GROUPING_WORDS = {
  [TASKS_GROUPING.STATUS]: "Status",
  [TASKS_GROUPING.PRIORITY]: "Priority",
  [TASKS_GROUPING.REPOSITORY]: "Repository",
  [TASKS_GROUPING.ASSIGNEE]: "Assignee",
  [TASKS_GROUPING.MANAGER]: "Manager",
  [TASKS_GROUPING.CREATOR]: "Creator",
  [TASKS_GROUPING.NONE]: "None",
} as const satisfies Record<TasksGrouping, string>;

/** What an order is called, on the Tasks page's Order by and the iPhone's alike. */
export const TASKS_ORDER_WORDS = {
  [TASKS_ORDER.PRIORITY]: "Priority",
  [TASKS_ORDER.UPDATED]: "Last updated",
  [TASKS_ORDER.CREATED]: "Created",
  [TASKS_ORDER.NAME]: "Name",
} as const satisfies Record<TasksOrder, string>;

/** What each completed window is called, in the order Show completed lists them. */
export const COMPLETED_WINDOW_WORDS = {
  [COMPLETED_WINDOW.NONE]: "None",
  [COMPLETED_WINDOW.PAST_WEEK]: "Past week",
  [COMPLETED_WINDOW.PAST_MONTH]: "Past month",
  [COMPLETED_WINDOW.ALL]: "All",
} as const satisfies Record<CompletedWindow, string>;

/** What the View options menus call their choices: the submenus that group and order the tasks, the window of finished work, the switch that stands each sub-task beside its parent, as Linear's "Sub-issues" does, rather than only under it, and the act that puts the view back. */
export const TASKS_VIEW_WORDS = {
  GROUP_BY: "Group by",
  ORDER_BY: "Order by",
  SHOW_COMPLETED: "Show completed",
  SHOW_SUB_TASKS: "Show sub-tasks",
  RESET_VIEW: "Reset view",
} as const;

/** What the Tasks page's List and Board say where they hold nothing: a group or column with no task, and a view the filter leaves empty. */
export const TASKS_EMPTY_WORDS = {
  NO_TASKS: `No ${TERM.TASK.many}`,
  NONE_STANDING: `${noMatchWords(TERM.TASK)} this view`,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How far back each window that reaches back at all reaches, in milliseconds. */
const COMPLETED_WINDOW_MS = {
  [COMPLETED_WINDOW.PAST_WEEK]: 7 * DAY_MS,
  [COMPLETED_WINDOW.PAST_MONTH]: 30 * DAY_MS,
} as const;

/** How one view lays the tasks that stand out. */
export interface TasksDisplay {
  readonly grouping: TasksGrouping;
  readonly order: TasksOrder;
  /** Whether a status's or a priority's group stands with no task in it. */
  readonly emptyGroups: boolean;
  /** Which of the Done and Canceled tasks stand, by when each was finished. */
  readonly completed: CompletedWindow;
  /** Whether the pinned tasks, then the account's sections, lead the List before its groups. */
  readonly pinnedFirst: boolean;
  /** Whether a sub-task stands beside its parent; off, it stands only under it, its parent's count saying how many there are (`withSubTasksShown`). */
  readonly subTasks: boolean;
  /** The properties drawn, in `TASK_PROPERTY_ORDER`. */
  readonly properties: readonly TaskProperty[];
}

/**
 * A display as a view keeps it: each choice optional, so one kept by an
 * earlier build reads over the view's own for whatever it lacks; and the
 * properties the view offered when it was kept, every one where it says none.
 */
export type KeptTasksDisplay = Partial<TasksDisplay> & {
  readonly offered?: readonly TaskProperty[];
};

/**
 * A display kept when its view offered only `offered`, read today: each
 * property offered since stands as the view's own display, `initial`, draws
 * it, so a property a card gained is drawn rather than read as one turned
 * off; the rest stand as kept.
 */
function withPropertiesOffered(
  properties: readonly TaskProperty[],
  offered: readonly TaskProperty[],
  initial: readonly TaskProperty[],
): readonly TaskProperty[] {
  return TASK_PROPERTY_ORDER.filter((property) =>
    offered.includes(property) ? properties.includes(property) : initial.includes(property),
  );
}

/**
 * The display a view kept, over its own `initial` for whatever it lacks. Its
 * properties were chosen among those it says it was offered; one offered
 * since stands as `initial` draws it (`withPropertiesOffered`).
 */
export function keptTasksDisplay(kept: KeptTasksDisplay, initial: TasksDisplay): TasksDisplay {
  const { offered, properties, ...rest } = kept;

  return {
    ...initial,
    ...rest,
    properties:
      properties === undefined
        ? initial.properties
        : withPropertiesOffered(properties, offered ?? TASK_PROPERTY_ORDER, initial.properties),
  };
}

/** The List until its reader changes it: by status from the work under way, the most pressing first, nothing settled, only the tasks at the top, each parent's row counting its sub-tasks, the pins and sections leading, each row drawing all but its creator, its assignee saying who is on it. */
export const DEFAULT_LIST_DISPLAY: TasksDisplay = {
  grouping: TASKS_GROUPING.STATUS,
  order: TASKS_ORDER.PRIORITY,
  emptyGroups: false,
  completed: COMPLETED_WINDOW.NONE,
  pinnedFirst: true,
  subTasks: false,
  properties: TASK_PROPERTY_ORDER.filter((property) => property !== TASK_PROPERTY.CREATOR),
};

/**
 * The properties a List's row folds away as the list's width runs short,
 * the first folded first: who made it, its agents' work, how many of its
 * sub-tasks are finished, its repository, its key, and what waits on the
 * reader. Its chips and its time never fold,
 * so a phone's List, which has no room for any of these, draws those alone.
 */
export const LIST_FOLD_ORDER: readonly ListColumn[] = [
  TASK_PROPERTY.CREATOR,
  TASK_PROPERTY.AGENTS,
  LIST_COLUMN.SUB_TASKS,
  TASK_PROPERTY.REPOSITORY,
  TASK_PROPERTY.KEY,
  TASK_PROPERTY.WAITING,
];

/** The room, in CSS pixels, each property's column takes in a List's row at its widest, the gap before it included. */
const LIST_COLUMN_ROOM = {
  [TASK_PROPERTY.PRIORITY]: 32,
  [TASK_PROPERTY.KEY]: 72,
  [TASK_PROPERTY.STATUS]: 32,
  [TASK_PROPERTY.WAITING]: 36,
  [TASK_PROPERTY.REPOSITORY]: 160,
  [TASK_PROPERTY.ASSIGNEE]: 32,
  [TASK_PROPERTY.CREATOR]: 140,
  [TASK_PROPERTY.AGENTS]: 100,
  [LIST_COLUMN.SUB_TASKS]: 76,
  [TASK_PROPERTY.UPDATED]: 76,
} as const satisfies Record<ListColumn, number>;

/** The room a List's row takes whatever it draws, in CSS pixels: its insets, and its ⋯ with the gap before it. */
const LIST_ROW_ROOM = 52;

/** The least room, in CSS pixels, a task's name keeps in a List's row before a property folds away for it: about thirty letters. */
const LIST_NAME_ROOM = 240;

/**
 * The properties a List as wide as `width` draws of those its display
 * chose: each in `LIST_FOLD_ORDER` folded away in turn until the rest
 * leave its name `LIST_NAME_ROOM`, so a narrowing list gives up its
 * properties one by one, always in the same order, before it squeezes the
 * name. Each column is counted at its widest, so a name never stands
 * squeezed for a column that turned out narrower than counted.
 */
export function listPropertiesFitting<Column extends ListColumn>(
  properties: readonly Column[],
  width: number,
): readonly Column[] {
  const needs = (shown: readonly Column[]) =>
    shown.reduce((room, property) => room + LIST_COLUMN_ROOM[property], LIST_ROW_ROOM);

  return LIST_FOLD_ORDER.reduce(
    (shown, folding) =>
      needs(shown) + LIST_NAME_ROOM <= width
        ? shown
        : shown.filter((property) => property !== folding),
    properties,
  );
}

/** The Board until its reader changes it: a column for every status, every one standing, the most pressing first, the settled finished in the past week, only the tasks at the top, each parent's card counting its sub-tasks, and each card drawing all but its creator and when it was last updated. */
export const DEFAULT_BOARD_DISPLAY: TasksDisplay = {
  grouping: TASKS_GROUPING.STATUS,
  order: TASKS_ORDER.PRIORITY,
  emptyGroups: true,
  completed: COMPLETED_WINDOW.PAST_WEEK,
  pinnedFirst: false,
  subTasks: false,
  properties: TASK_PROPERTY_ORDER.filter(
    (property) => property !== TASK_PROPERTY.UPDATED && property !== TASK_PROPERTY.CREATOR,
  ),
};

/** What heads one group: a pin, a section, or a value of the grouping. */
export const TASKS_GROUP = {
  PINNED: "pinned",
  SECTION: "section",
  STATUS: "status",
  PRIORITY: "priority",
  REPOSITORY: "repository",
  ASSIGNEE: "assignee",
  MANAGER: "manager",
  CREATOR: "creator",
  ALL: "all",
} as const;

/** What one group stands for. */
export type TasksGroupHead =
  | { readonly kind: typeof TASKS_GROUP.PINNED }
  | { readonly kind: typeof TASKS_GROUP.SECTION; readonly sectionId: string }
  | { readonly kind: typeof TASKS_GROUP.STATUS; readonly status: TaskStatus }
  | { readonly kind: typeof TASKS_GROUP.PRIORITY; readonly priority: TaskPriority }
  | { readonly kind: typeof TASKS_GROUP.REPOSITORY; readonly repository: string | null }
  | { readonly kind: typeof TASKS_GROUP.ASSIGNEE; readonly assigneeId: string | null }
  | {
      readonly kind: typeof TASKS_GROUP.MANAGER;
      readonly managerAgentId: string | null;
      /** Whether a task may be put under it now: No Manager, or a Manager the workspace still offers, not one archived since. */
      readonly offered: boolean;
    }
  | { readonly kind: typeof TASKS_GROUP.CREATOR; readonly creatorId: string | null }
  | { readonly kind: typeof TASKS_GROUP.ALL };

/** One group as drawn: what heads it, and its tasks in order. */
export interface TasksGroup {
  readonly head: TasksGroupHead;
  readonly tasks: readonly TaskSummary[];
  /** How many of a settled status's tasks the completed window leaves out as finished before it; absent where it leaves none. */
  readonly older?: number;
}

/** A section of the account's as the List is handed it: its id and its tasks' ids, in the section's own order. */
export interface TasksSection {
  readonly sectionId: string;
  readonly taskIds: readonly string[];
}

/**
 * The order the List runs its status groups in: the work under way first,
 * then what waits, then the settled, as a reader scans for what is moving
 * before what is filed. The Board's columns run as work moves instead
 * (`TASK_STATUS_ORDER`).
 */
const TASKS_LIST_STATUS_ORDER: readonly TaskStatus[] = [
  TASK_STATUS.IN_PROGRESS,
  TASK_STATUS.TODO,
  TASK_STATUS.BACKLOG,
  TASK_STATUS.DONE,
  TASK_STATUS.CANCELED,
];

/** A task's status, Todo for one from a service before statuses. */
export function statusOf(task: Pick<TaskSummary, "status">): TaskStatus {
  return task.status ?? TASK_STATUS.TODO;
}

/** A task's priority, No priority for one from a service before priorities. */
export function priorityOf(task: Pick<TaskSummary, "priority">): TaskPriority {
  return task.priority ?? TASK_PRIORITY.NONE;
}

/** Who a task is assigned to, by account id; null where no one is. */
function assigneeOf(task: TaskSummary): string | null {
  return task.assignee?.userId ?? null;
}

/** The Manager a task is under, by agent id; null where it is under none. */
function managerOf(task: TaskSummary): string | null {
  return task.manager?.agentId ?? null;
}

/** Who created a task, by account id: the creator the wire names, else its owner; null where neither is. */
function creatorOf(task: TaskSummary): string | null {
  return task.createdBy?.userId ?? task.ownerId ?? null;
}

/** Who made a task: a coding agent, one an automation's run started among them, whose task names the automation; else a person by hand. */
function makerOf(task: Pick<TaskSummary, "origin">): TaskMaker {
  return task.origin?.actor === DESCRIPTION_ACTOR.AGENT ? TASK_MAKER.AGENT : TASK_MAKER.PERSON;
}

/** A field's values on one task: one for every field but Followed by, which holds each of its followers. */
function fieldValues(task: TaskSummary, field: TasksFilterField): readonly (string | null)[] {
  switch (field) {
    case TASKS_FILTER_FIELD.STATUS:
      return [statusOf(task)];
    case TASKS_FILTER_FIELD.PRIORITY:
      return [priorityOf(task)];
    case TASKS_FILTER_FIELD.ASSIGNEE:
      return [assigneeOf(task)];
    case TASKS_FILTER_FIELD.MANAGER:
      return [managerOf(task)];
    case TASKS_FILTER_FIELD.CREATOR:
      return [creatorOf(task)];
    case TASKS_FILTER_FIELD.FOLLOWER:
      return (task.followers ?? []).map((follower) => follower.userId);
    case TASKS_FILTER_FIELD.MADE_BY:
      return [makerOf(task)];
    case TASKS_FILTER_FIELD.REPOSITORY:
      return [task.repository];
  }
}

/** The values a filter keeps for one field; none where it filters nothing by it. */
export function filterValues(
  filter: TasksFilter,
  field: TasksFilterField,
): readonly (string | null)[] {
  return filter[field] ?? [];
}

/** The fields a filter narrows by, in `TASKS_FILTER_FIELD`'s order. */
export function filteredFields(filter: TasksFilter): readonly TasksFilterField[] {
  return Object.values(TASKS_FILTER_FIELD).filter(
    (field) => filterValues(filter, field).length > 0,
  );
}

/** Whether a task holds one of each filtered field's values. */
function inFilter(task: TaskSummary, filter: TasksFilter): boolean {
  return filteredFields(filter).every((field) => {
    const kept = filterValues(filter, field);

    return fieldValues(task, field).some((value) => kept.includes(value));
  });
}

/** The filter with one value of a field turned on or off; a field left with none is dropped. */
export function toggledFilter<F extends TasksFilterField>(
  filter: TasksFilter,
  field: F,
  value: NonNullable<TasksFilter[F]>[number],
): TasksFilter {
  const held = filterValues(filter, field);
  const next = held.includes(value) ? held.filter((each) => each !== value) : [...held, value];

  return withField(filter, field, next);
}

/** The filter with a field's values set; a field set to none is dropped. */
function withField(
  filter: TasksFilter,
  field: TasksFilterField,
  values: readonly (string | null)[],
): TasksFilter {
  const { [field]: _dropped, ...rest } = filter;

  return values.length === 0 ? rest : { ...rest, [field]: values };
}

/** The filter without one field. */
export function clearedField(filter: TasksFilter, field: TasksFilterField): TasksFilter {
  return withField(filter, field, []);
}

/** How many tasks hold each value of a field, among the tasks handed. */
export function valueCounts(
  tasks: readonly TaskSummary[],
  field: TasksFilterField,
): ReadonlyMap<string | null, number> {
  const counts = new Map<string | null, number>();

  for (const task of tasks) {
    for (const value of fieldValues(task, field)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  return counts;
}

/** When a settled task was finished: as the service kept it, else its last save, for one from a service before it kept that. */
function finishedAt(task: TaskSummary): number {
  return task.completedAt ?? task.updatedAt;
}

/** Whether a settled task finished at `at` falls within the window, as of `now`. */
function inWindow(completed: CompletedWindow, at: number, now: number): boolean {
  switch (completed) {
    case COMPLETED_WINDOW.NONE:
      return false;
    case COMPLETED_WINDOW.ALL:
      return true;
    case COMPLETED_WINDOW.PAST_WEEK:
    case COMPLETED_WINDOW.PAST_MONTH:
      return now - at <= COMPLETED_WINDOW_MS[completed];
  }
}

/**
 * Whether the view shows settled tasks in full, past those finished lately:
 * its Status filter naming Done or Canceled, which the window holds none of
 * back, or, where it names no status, its completed window at All. Note that
 * a Status filter naming only open statuses lets no settled task stand
 * whatever the window, so the view reads none past the list.
 */
export function showsSettledInFull(filter: TasksFilter, display: TasksDisplay): boolean {
  if (filterValues(filter, TASKS_FILTER_FIELD.STATUS).length > 0) {
    return namedByFilter(filter, TASK_STATUS.DONE) || namedByFilter(filter, TASK_STATUS.CANCELED);
  }

  return display.completed === COMPLETED_WINDOW.ALL;
}

/** Whether the completed window keeps a task standing: every open one, and a settled one finished within the window, as of `now`. */
export function standsCompleted(
  task: TaskSummary,
  completed: CompletedWindow,
  now: number,
): boolean {
  return !isTaskSettled(statusOf(task)) || inWindow(completed, finishedAt(task), now);
}

/** Whether a group may hold settled tasks: any group but one of a status still open. */
export function mayHoldSettled(head: TasksGroupHead): boolean {
  return head.kind !== TASKS_GROUP.STATUS || isTaskSettled(head.status);
}

/** Whether any group that may hold settled tasks draws one row, whose run has an end to scroll to. */
export function settledRowsDrawn(groups: readonly TasksGroup[]): boolean {
  return groups.some((group) => mayHoldSettled(group.head) && group.tasks.length > 0);
}

/** What the filter and the display leave of the tasks: those that stand, and the settled the window leaves out as finished before it. */
interface StandingTasks {
  readonly standing: readonly TaskSummary[];
  readonly older: readonly TaskSummary[];
}

/** Whether the filter names a status itself, so the completed window holds none of its tasks back. */
function namedByFilter(filter: TasksFilter, status: TaskStatus): boolean {
  return filterValues(filter, TASKS_FILTER_FIELD.STATUS).includes(status);
}

/**
 * The tasks that stand: those in the filter, every open one, every settled
 * one of a status the filter names, and the other settled the completed
 * window keeps; and beside them the settled it leaves out as older, none
 * where it keeps no settled task at all. A Status filter of Done is asked
 * for its Done tasks, so the window, which keeps finished work out of the
 * way of the open, never empties it.
 */
function standingTasks(
  tasks: readonly TaskSummary[],
  filter: TasksFilter,
  display: TasksDisplay,
  now: number,
): StandingTasks {
  const standing: TaskSummary[] = [];
  const older: TaskSummary[] = [];

  for (const task of tasks) {
    if (!inFilter(task, filter)) continue;
    const status = statusOf(task);

    if (
      !isTaskSettled(status) ||
      namedByFilter(filter, status) ||
      inWindow(display.completed, finishedAt(task), now)
    ) {
      standing.push(task);
    } else if (display.completed !== COMPLETED_WINDOW.NONE) {
      older.push(task);
    }
  }

  return { standing, older };
}

/**
 * The tasks that stand as the display lays out sub-tasks: all of them where
 * it shows sub-tasks; else those at the top of the tree the standing nest
 * into, as the sidebar nests them (`topTasks`), so a sub-task stands only
 * under its standing ancestor, and the older at the top of the tree they
 * nest into beside the standing, so "+ N older" counts only what showing
 * them draws. A sub-task whose every ancestor the filter or the window
 * leaves out stands on its own, as a pinned one does.
 */
function withSubTasksShown(
  { standing, older }: StandingTasks,
  every: readonly TaskSummary[],
  display: TasksDisplay,
): StandingTasks {
  if (display.subTasks) return { standing, older };
  const byId = tasksById(every);
  const olderIds = new Set(older.map(taskIdOf));

  return {
    standing: topTasks(standing, byId),
    older: topTasks([...standing, ...older], byId).filter((task) => olderIds.has(task.id)),
  };
}

/** A priority's rank, the most pressing first. */
function priorityRank(task: TaskSummary): number {
  return TASK_PRIORITY_ORDER.indexOf(priorityOf(task));
}

/** Two tasks in the order chosen; a tie falls to the later activity. */
function byOrder(order: TasksOrder): (a: TaskSummary, b: TaskSummary) => number {
  const latest = (a: TaskSummary, b: TaskSummary) =>
    taskTime(b, TASK_ORDER.UPDATED) - taskTime(a, TASK_ORDER.UPDATED);

  switch (order) {
    case TASKS_ORDER.PRIORITY:
      return (a, b) => priorityRank(a) - priorityRank(b) || latest(a, b);
    case TASKS_ORDER.UPDATED:
      return latest;
    case TASKS_ORDER.CREATED:
      return (a, b) => b.createdAt - a.createdAt || latest(a, b);
    case TASKS_ORDER.NAME:
      return (a, b) => a.name.localeCompare(b.name) || latest(a, b);
  }
}

/** The values a grouping by a finite field may stand groups for, in order, the filter's own where it keeps any. */
function finiteValues<T extends string>(
  order: readonly T[],
  kept: readonly (string | null)[],
  shown: (value: T) => boolean,
): readonly T[] {
  return order.filter((value) => shown(value) && (kept.length === 0 || kept.includes(value)));
}

/**
 * The order of two people's groups, each by account id: the reader's own
 * first, then each other's by their name, then the tasks with no one, as the
 * sidebar orders its people's groups.
 */
function byPerson(
  readerId: string | undefined,
  personName: (userId: string) => string,
): (a: string | null, b: string | null) => number {
  const rank = (id: string | null) => (id === null ? 2 : id === readerId ? 0 : 1);

  return (a, b) =>
    rank(a) - rank(b) ||
    (a === null || b === null ? 0 : personName(a).localeCompare(personName(b)));
}

/**
 * The order of two Managers' groups, each by agent id: by the Manager's
 * name, then the tasks under none last.
 */
function byManager(
  managerName: (agentId: string) => string,
): (a: string | null, b: string | null) => number {
  return (a, b) =>
    a === null || b === null
      ? Number(a === null) - Number(b === null)
      : managerName(a).localeCompare(managerName(b));
}

/** What a grouping groups by, and the head of one value's group. */
interface GroupingRule {
  readonly keyOf: (task: TaskSummary) => string | null;
  readonly head: (value: string | null) => TasksGroupHead;
  /** The values that stand as groups even with no task in them, in order, where empty groups are shown. */
  readonly standing: readonly (string | null)[];
  /** The order of two values' groups. */
  readonly compare: (a: string | null, b: string | null) => number;
}

/** What each grouping groups by, under a filter and a display, and the order its groups run in. */
function groupingRule(grouping: TasksGrouping, context: GroupingContext): GroupingRule | undefined {
  const { filter, display, statusOrder, readerId, personName, members, managers, managerName } =
    context;

  const ranked = (order: readonly (string | null)[]) => (a: string | null, b: string | null) =>
    order.indexOf(a) - order.indexOf(b);

  switch (grouping) {
    case TASKS_GROUPING.STATUS: {
      const statuses = finiteValues(
        statusOrder,
        filterValues(filter, TASKS_FILTER_FIELD.STATUS),
        (status) =>
          !isTaskSettled(status) ||
          namedByFilter(filter, status) ||
          display.completed !== COMPLETED_WINDOW.NONE,
      );

      return {
        keyOf: statusOf,
        head: (value) => ({
          kind: TASKS_GROUP.STATUS,
          status: TASK_STATUS_ORDER.find((status) => status === value) ?? TASK_STATUS.TODO,
        }),
        standing: statuses,
        compare: ranked(statusOrder),
      };
    }

    case TASKS_GROUPING.PRIORITY:
      return {
        keyOf: priorityOf,
        head: (value) => ({
          kind: TASKS_GROUP.PRIORITY,
          priority:
            TASK_PRIORITY_ORDER.find((priority) => priority === value) ?? TASK_PRIORITY.NONE,
        }),
        standing: finiteValues(
          TASK_PRIORITY_ORDER,
          filterValues(filter, TASKS_FILTER_FIELD.PRIORITY),
          () => true,
        ),
        compare: ranked(TASK_PRIORITY_ORDER),
      };
    case TASKS_GROUPING.REPOSITORY:
      return {
        keyOf: (task) => task.repository,
        head: (repository) => ({ kind: TASKS_GROUP.REPOSITORY, repository }),
        standing: [],
        // Note that the tasks with no repository stand last, whatever the names.
        compare: (a, b) =>
          a === null || b === null
            ? Number(a === null) - Number(b === null)
            : repositoryParts(a).repo.localeCompare(repositoryParts(b).repo) || a.localeCompare(b),
      };
    case TASKS_GROUPING.ASSIGNEE: {
      const kept = filterValues(filter, TASKS_FILTER_FIELD.ASSIGNEE);
      const people = new Set([...(readerId === undefined ? [] : [readerId]), ...members]);

      return {
        keyOf: assigneeOf,
        head: (assigneeId) => ({ kind: TASKS_GROUP.ASSIGNEE, assigneeId }),
        // Note that every member stands, and no one, where empty groups do, so a card has a column to be dropped onto for someone with no task yet.
        standing: [...people, null].filter((id) => kept.length === 0 || kept.includes(id)),
        compare: byPerson(readerId, personName),
      };
    }

    case TASKS_GROUPING.MANAGER: {
      const kept = filterValues(filter, TASKS_FILTER_FIELD.MANAGER);

      return {
        keyOf: managerOf,
        head: (managerAgentId) => ({
          kind: TASKS_GROUP.MANAGER,
          managerAgentId,
          offered: managerAgentId === null || managers.includes(managerAgentId),
        }),
        // Note that every Manager stands, and no Manager, where empty groups do, so a card has a column to be dropped onto for a Manager with no task yet.
        standing: [...managers, null].filter((id) => kept.length === 0 || kept.includes(id)),
        compare: byManager(managerName),
      };
    }

    case TASKS_GROUPING.CREATOR:
      return {
        keyOf: creatorOf,
        head: (creatorId) => ({ kind: TASKS_GROUP.CREATOR, creatorId }),
        standing: [],
        compare: byPerson(readerId, personName),
      };
    case TASKS_GROUPING.NONE:
      return undefined;
  }
}

/** What a grouping is worked out against. */
interface GroupingContext {
  readonly filter: TasksFilter;
  readonly display: TasksDisplay;
  readonly statusOrder: readonly TaskStatus[];
  readonly readerId: string | undefined;
  readonly personName: (userId: string) => string;
  readonly members: readonly string[];
  readonly managers: readonly string[];
  readonly managerName: (agentId: string) => string;
}

/** A Manager a grouping by Manager stands a group for: its agent id, and its name, which the groups are ordered by. */
export type GroupedManager = Pick<TaskManagerRef, "agentId" | "name">;

/** The Managers' ids, and each Manager's name by its id: as `managers` names it, else as a task under it names it. */
function managersContext(
  tasks: readonly TaskSummary[],
  managers: readonly GroupedManager[],
): Pick<GroupingContext, "managers" | "managerName"> {
  const names = new Map<string, string>();

  for (const task of tasks)
    if (task.manager !== undefined) names.set(task.manager.agentId, task.manager.name);

  for (const manager of managers) names.set(manager.agentId, manager.name);

  return {
    managers: managers.map((manager) => manager.agentId),
    managerName: (agentId) => names.get(agentId) ?? "",
  };
}

/** A group from its head and its tasks, with how many older settled tasks it leaves out where it leaves any. */
function group(head: TasksGroupHead, tasks: readonly TaskSummary[], older = 0): TasksGroup {
  return older === 0 ? { head, tasks } : { head, tasks, older };
}

/** How many of the tasks hold each status. */
function countByStatus(tasks: readonly TaskSummary[]): ReadonlyMap<string | null, number> {
  const counts = new Map<string | null, number>();

  for (const task of tasks) counts.set(statusOf(task), (counts.get(statusOf(task)) ?? 0) + 1);

  return counts;
}

/**
 * The tasks grouped by the grouping chosen, each group in the order chosen,
 * the groups in their own order. Grouped by status, a settled status's group
 * counts the `older` tasks the window left out of it, and stands for them
 * even with no task of its own, so they are a press away.
 */
function groupedBy(
  { standing: tasks, older }: StandingTasks,
  context: GroupingContext,
): readonly TasksGroup[] {
  const { display } = context;
  const ordered = tasks.toSorted(byOrder(display.order));
  const rule = groupingRule(display.grouping, context);

  if (rule === undefined)
    return ordered.length === 0 ? [] : [group({ kind: TASKS_GROUP.ALL }, ordered)];

  const olderBy =
    display.grouping === TASKS_GROUPING.STATUS ? countByStatus(older) : new Map<string, number>();

  const held = new Map<string | null, TaskSummary[]>();

  if (display.emptyGroups) for (const value of rule.standing) held.set(value, []);

  for (const value of olderBy.keys()) if (!held.has(value)) held.set(value, []);

  for (const task of ordered) {
    const value = rule.keyOf(task);
    const members = held.get(value);

    if (members === undefined) held.set(value, [task]);
    else members.push(task);
  }

  return [...held]
    .sort(([a], [b]) => rule.compare(a, b))
    .map(([value, members]) => group(rule.head(value), members, olderBy.get(value)));
}

/**
 * The List's groups: where the display leads with them, the pinned tasks
 * first, in the order handed, then each of the account's sections, in its
 * own order, then the rest under the grouping chosen, a sub-task among them
 * under its parent alone where the display hides sub-tasks
 * (`withSubTasksShown`). Every group holds only
 * the tasks that stand (`standingTasks`), and a task stands in one group
 * alone: a pin before its section, a section before its grouping's group.
 * Pinned left with no task is not drawn, though every section is, so a row
 * may be dragged into it; a status's or a priority's group is where the
 * display shows empty groups.
 */
export function tasksListGroups(
  tasks: readonly TaskSummary[],
  {
    filter,
    display,
    pinned,
    sections,
    readerId,
    personName,
    members,
    managers = [],
    now,
  }: {
    filter: TasksFilter;
    display: TasksDisplay;
    /** The pinned tasks' ids, in the order the sidebar's Pinned draws them. */
    pinned: readonly string[];
    sections: readonly TasksSection[];
    readerId: string | undefined;
    /** A person's name as the page says it, which the assignees' and the creators' groups are ordered by. */
    personName: (userId: string) => string;
    /** The workspace's members, by account id, each of whom an assignee's group stands for where empty groups do. */
    members: readonly string[];
    /** The workspace's Managers, each of whom a Manager's group stands for where empty groups do; none where unsaid. */
    managers?: readonly GroupedManager[];
    /** Epoch milliseconds now, which the completed window reaches back from. */
    now: number;
  },
): readonly TasksGroup[] {
  const stood = standingTasks(tasks, filter, display, now);
  const { standing } = stood;
  const groups: TasksGroup[] = [];
  const placed = new Set<string>();

  if (display.pinnedFirst) {
    const byId = new Map(standing.map((task) => [task.id, task]));

    const take = (ids: readonly string[]) =>
      ids.flatMap((id) => {
        const task = byId.get(id);

        if (task === undefined || placed.has(id)) return [];
        placed.add(id);

        return [task];
      });

    const pins = take(pinned);

    if (pins.length > 0) groups.push(group({ kind: TASKS_GROUP.PINNED }, pins));

    // Note that every section stands, empty ones too, so a row can be dragged into it, as the sidebar draws one.
    for (const { sectionId, taskIds } of sections) {
      groups.push(group({ kind: TASKS_GROUP.SECTION, sectionId }, take(taskIds)));
    }
  }

  // Note that a pin or a section takes its tasks before sub-tasks fold under their parents, so one the member put there stands there, as in the sidebar.
  const folded = withSubTasksShown(stood, tasks, display);
  const rest = folded.standing.filter((task) => !placed.has(task.id));

  const context = {
    filter,
    display,
    statusOrder: TASKS_LIST_STATUS_ORDER,
    readerId,
    personName,
    members,
    ...managersContext(tasks, managers),
  };

  return [...groups, ...groupedBy({ standing: rest, older: folded.older }, context)];
}

/**
 * The Board's columns: a column for each status, or each priority, as work
 * moves through them, or each assignee, the reader first, or each Manager, by name, the display's
 * grouping chooses, each holding the tasks that stand in it in the order
 * chosen. A grouping the Board does not stand columns by is read as Status.
 * A column with no task stands where the display shows empty groups.
 */
export function tasksBoardColumns(
  tasks: readonly TaskSummary[],
  {
    filter,
    display,
    readerId,
    personName,
    members,
    managers = [],
    now,
  }: {
    filter: TasksFilter;
    display: TasksDisplay;
    readerId: string | undefined;
    /** A person's name as the page says it, which the assignees' columns are ordered by. */
    personName: (userId: string) => string;
    /** The workspace's members, by account id, each of whom an assignee's column stands for where empty groups do. */
    members: readonly string[];
    /** The workspace's Managers, each of whom a Manager's column stands for where empty groups do; none where unsaid. */
    managers?: readonly GroupedManager[];
    /** Epoch milliseconds now, which the completed window reaches back from. */
    now: number;
  },
): readonly TasksGroup[] {
  const grouping = boardGrouping(display.grouping);

  return groupedBy(withSubTasksShown(standingTasks(tasks, filter, display, now), tasks, display), {
    filter,
    display: { ...display, grouping },
    statusOrder: TASK_STATUS_ORDER,
    readerId,
    personName,
    members,
    ...managersContext(tasks, managers),
  });
}

/** The grouping the Board stands its columns by: the one chosen where it can, else Status. */
export function boardGrouping(grouping: TasksGrouping): TasksGrouping {
  return BOARD_GROUPINGS.includes(grouping) ? grouping : TASKS_GROUPING.STATUS;
}
