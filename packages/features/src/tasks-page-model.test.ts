import { expect, test } from "vitest";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import {
  DESCRIPTION_ACTOR,
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskPriority,
  type TaskStatus,
  type TaskSummary,
} from "./task-wire.js";
import {
  COMPLETED_WINDOW,
  clearedField,
  DEFAULT_BOARD_DISPLAY,
  DEFAULT_LIST_DISPLAY,
  keptTasksDisplay,
  LIST_COLUMN,
  listPropertiesFitting,
  NO_TASKS_FILTER,
  showsSettledInFull,
  TASK_MAKER,
  TASK_PROPERTY,
  TASK_PROPERTY_ORDER,
  TASKS_FILTER_FIELD,
  TASKS_GROUP,
  TASKS_GROUPING,
  TASKS_ORDER,
  type TaskProperty,
  type TasksDisplay,
  type TasksFilter,
  type TasksGroup,
  type TasksGroupHead,
  tasksBoardColumns,
  tasksListGroups,
  toggledFilter,
  valueCounts,
} from "./tasks-page-model.js";

/**
 * tasks-page-model.test.ts -- the Tasks page's filter narrows the tasks by
 * each field it keeps, and-ed; its display groups them, orders each group,
 * stands empty groups or not, shows the settled finished within a window
 * (ending a settled group on how many older it leaves out), and leads the List
 * with the pins and sections; the Board stands columns by status, by
 * priority, by assignee, or by Manager alone; and a display an earlier build kept draws
 * the properties offered since as the view's own display does.
 */

const DEAN = "user-dean";
const MAYA = "user-maya";
const ARLO = "user-arlo";
const ZOE = "user-zoe";

/** The instant the page is read at. */
const NOW = Date.UTC(2026, 9, 21, 12);

const DAY = 24 * 60 * 60 * 1000;

const NAMES = new Map([
  [DEAN, "Dean Stratakos"],
  [MAYA, "Maya Okafor"],
  [ARLO, "Arlo Finch"],
  [ZOE, "Zoe Park"],
]);

/** A task by name, with what it stands at; `updatedAt` doubles as its start where none is given. */
function task(
  name: string,
  {
    status,
    priority,
    repository = "acme/relay",
    creator,
    assignee,
    updatedAt = 1,
    createdAt = updatedAt,
    completedAt,
    parent,
    followers,
  }: {
    status?: TaskStatus;
    priority?: TaskPriority;
    repository?: string | null;
    creator?: string;
    assignee?: string;
    updatedAt?: number;
    createdAt?: number;
    completedAt?: number;
    /** The name of the task it is a sub-task of. */
    parent?: string;
    /** Who follows it, by account id. */
    followers?: readonly string[];
  } = {},
): TaskSummary {
  return {
    id: name,
    workspaceId: "workspace-acme",
    name,
    createdAt,
    updatedAt,
    repository,
    ...(status === undefined ? undefined : { status }),
    ...(priority === undefined ? undefined : { priority }),
    ...(completedAt === undefined ? undefined : { completedAt }),
    ...(parent === undefined ? undefined : { parentTaskId: parent }),
    ...(followers === undefined
      ? undefined
      : {
          followers: followers.map((userId) => ({ userId, assignee: false, machines: false })),
        }),
    ...(creator === undefined
      ? undefined
      : { ownerId: creator, createdBy: { userId: creator, name: NAMES.get(creator) ?? "" } }),
    ...(assignee === undefined
      ? undefined
      : { assignee: { userId: assignee, name: NAMES.get(assignee) ?? "" } }),
  };
}

/** What a group stands for: its kind, and the value it heads where it heads one. */
function headOf(head: TasksGroupHead): readonly (string | null)[] {
  switch (head.kind) {
    case TASKS_GROUP.PINNED:
    case TASKS_GROUP.ALL:
      return [head.kind];
    case TASKS_GROUP.SECTION:
      return [head.kind, head.sectionId];
    case TASKS_GROUP.STATUS:
      return [head.kind, head.status];
    case TASKS_GROUP.PRIORITY:
      return [head.kind, head.priority];
    case TASKS_GROUP.REPOSITORY:
      return [head.kind, head.repository];
    case TASKS_GROUP.ASSIGNEE:
      return [head.kind, head.assigneeId];
    case TASKS_GROUP.MANAGER:
      return [head.kind, head.managerAgentId];
    case TASKS_GROUP.CREATOR:
      return [head.kind, head.creatorId];
  }
}

/** Each group as what it stands for and its tasks' names. */
const drawn = (groups: readonly TasksGroup[]) =>
  groups.map((group) => [headOf(group.head), group.tasks.map((each) => each.name)]);

/** The List's groups with no pins and no sections. */
const listed = (
  tasks: readonly TaskSummary[],
  display: Partial<TasksDisplay> = {},
  filter: TasksFilter = NO_TASKS_FILTER,
) =>
  drawn(
    tasksListGroups(tasks, {
      filter,
      display: { ...DEFAULT_LIST_DISPLAY, ...display },
      pinned: [],
      sections: [],
      readerId: DEAN,
      personName: (userId) => NAMES.get(userId) ?? "",
      members: [],
      now: NOW,
    }),
  );

test("the List at first runs the open work by status from the work under way, the most pressing first, and leaves the settled out", () => {
  const tasks = [
    task("Filed", { status: TASK_STATUS.BACKLOG, priority: TASK_PRIORITY.LOW }),
    task("Under way", {
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.LOW,
      updatedAt: 2,
    }),
    task("Urgent", { status: TASK_STATUS.IN_PROGRESS, priority: TASK_PRIORITY.URGENT }),
    task("Shipped", { status: TASK_STATUS.DONE }),
    task("Dropped", { status: TASK_STATUS.CANCELED }),
    task("Older service"),
  ];

  expect(listed(tasks)).toEqual([
    [
      ["status", "in-progress"],
      ["Urgent", "Under way"],
    ],
    [["status", "todo"], ["Older service"]],
    [["status", "backlog"], ["Filed"]],
  ]);
  expect(listed(tasks, { completed: COMPLETED_WINDOW.ALL }).map(([head]) => head)).toEqual([
    ["status", "in-progress"],
    ["status", "todo"],
    ["status", "backlog"],
    ["status", "done"],
    ["status", "canceled"],
  ]);
});

test("a filter keeps the tasks holding one of each field's values, its fields and-ed, and a field cleared filters nothing again", () => {
  const tasks = [
    task("Dean's urgent", { priority: TASK_PRIORITY.URGENT, creator: DEAN }),
    task("Maya's urgent", { priority: TASK_PRIORITY.URGENT, creator: MAYA }),
    task("Dean's high", { priority: TASK_PRIORITY.HIGH, creator: DEAN }),
    task("Dean's unweighed, nowhere", { creator: DEAN, repository: null }),
  ];

  let filter = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.CREATOR, DEAN);
  filter = toggledFilter(filter, TASKS_FILTER_FIELD.PRIORITY, TASK_PRIORITY.URGENT);
  filter = toggledFilter(filter, TASKS_FILTER_FIELD.PRIORITY, TASK_PRIORITY.NONE);

  expect(listed(tasks, { grouping: TASKS_GROUPING.NONE }, filter)).toEqual([
    [["all"], ["Dean's urgent", "Dean's unweighed, nowhere"]],
  ]);
  const nowhere = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.REPOSITORY, null);
  expect(listed(tasks, { grouping: TASKS_GROUPING.NONE }, nowhere)).toEqual([
    [["all"], ["Dean's unweighed, nowhere"]],
  ]);

  // A task stands under Followed by where any one of its followers is kept.
  const followed = [
    task("Followed by both", { followers: [MAYA, DEAN] }),
    task("Followed by Maya", { followers: [MAYA] }),
    task("Followed by no one"),
  ];

  const deans = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.FOLLOWER, DEAN);
  expect(listed(followed, { grouping: TASKS_GROUPING.NONE }, deans)).toEqual([
    [["all"], ["Followed by both"]],
  ]);
  expect(
    toggledFilter(
      clearedField(filter, TASKS_FILTER_FIELD.CREATOR),
      TASKS_FILTER_FIELD.PRIORITY,
      TASK_PRIORITY.URGENT,
    ),
  ).toEqual({ [TASKS_FILTER_FIELD.PRIORITY]: [TASK_PRIORITY.NONE] });
});

test("a status filter narrows the status groups, and empty groups stand only for the values the filter lets in", () => {
  const tasks = [task("Under way", { status: TASK_STATUS.IN_PROGRESS })];

  const filter = toggledFilter(
    toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.STATUS, TASK_STATUS.IN_PROGRESS),
    TASKS_FILTER_FIELD.STATUS,
    TASK_STATUS.DONE,
  );

  expect(listed(tasks, { emptyGroups: true }, filter)).toEqual([
    [["status", "in-progress"], ["Under way"]],
    [["status", "done"], []],
  ]);
  expect(listed(tasks, { emptyGroups: true })).toEqual([
    [["status", "in-progress"], ["Under way"]],
    [["status", "todo"], []],
    [["status", "backlog"], []],
  ]);
});

test("a settled status the filter names stands in full whatever the completed window, on the List and the Board alike", () => {
  const tasks = [
    task("Under way", { status: TASK_STATUS.IN_PROGRESS }),
    task("Shipped Monday", { status: TASK_STATUS.DONE, completedAt: NOW - 2 * DAY }),
    task("Shipped in spring", { status: TASK_STATUS.DONE, completedAt: NOW - 90 * DAY }),
    task("Dropped in spring", { status: TASK_STATUS.CANCELED, completedAt: NOW - 90 * DAY }),
  ];

  const done = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.STATUS, TASK_STATUS.DONE);

  expect(listed(tasks, { order: TASKS_ORDER.NAME }, done)).toEqual([
    [
      ["status", "done"],
      ["Shipped in spring", "Shipped Monday"],
    ],
  ]);

  const board = tasksBoardColumns(tasks, {
    filter: done,
    display: { ...DEFAULT_BOARD_DISPLAY, order: TASKS_ORDER.NAME, emptyGroups: false },
    readerId: DEAN,
    personName: () => "",
    members: [],
    now: NOW,
  }).map((column) => [headOf(column.head), column.tasks.map((each) => each.name), column.older]);

  expect(board).toEqual([[["status", "done"], ["Shipped in spring", "Shipped Monday"], undefined]]);
});

test("the settled past the list are read in only where they can stand: All with no status named, or a settled status the filter names", () => {
  const all = { ...DEFAULT_LIST_DISPLAY, completed: COMPLETED_WINDOW.ALL };
  const none = { ...DEFAULT_LIST_DISPLAY, completed: COMPLETED_WINDOW.NONE };
  const todo = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.STATUS, TASK_STATUS.TODO);
  const todoOrDone = toggledFilter(todo, TASKS_FILTER_FIELD.STATUS, TASK_STATUS.DONE);

  expect([
    showsSettledInFull(NO_TASKS_FILTER, all),
    showsSettledInFull(todo, all),
    showsSettledInFull(todoOrDone, none),
  ]).toEqual([true, false, true]);
});

test("grouped by repository the groups run by name and the tasks with none last; by creator the reader's own first, then teammates by name, then nobody's", () => {
  const tasks = [
    task("Web", { repository: "acme/web", creator: MAYA }),
    task("Nowhere", { repository: null }),
    task("Api", { repository: "acme/api", creator: DEAN }),
    task("Relay", { creator: MAYA }),
  ];

  expect(listed(tasks, { grouping: TASKS_GROUPING.REPOSITORY })).toEqual([
    [["repository", "acme/api"], ["Api"]],
    [["repository", "acme/relay"], ["Relay"]],
    [["repository", "acme/web"], ["Web"]],
    [["repository", null], ["Nowhere"]],
  ]);
  expect(listed(tasks, { grouping: TASKS_GROUPING.CREATOR, order: TASKS_ORDER.NAME })).toEqual([
    [["creator", DEAN], ["Api"]],
    [
      ["creator", MAYA],
      ["Relay", "Web"],
    ],
    [["creator", null], ["Nowhere"]],
  ]);
});

test("each order runs a group's tasks its own way, a tie falling to the latest activity", () => {
  const tasks = [
    task("Beta", { priority: TASK_PRIORITY.LOW, createdAt: 3, updatedAt: 3 }),
    task("Alpha", { priority: TASK_PRIORITY.HIGH, createdAt: 1, updatedAt: 9 }),
    task("Gamma", { createdAt: 5, updatedAt: 5 }),
  ];

  const run = (order: TasksDisplay["order"]) =>
    listed(tasks, { grouping: TASKS_GROUPING.NONE, order })[0]?.[1];

  expect(run(TASKS_ORDER.PRIORITY)).toEqual(["Alpha", "Beta", "Gamma"]);
  expect(run(TASKS_ORDER.UPDATED)).toEqual(["Alpha", "Gamma", "Beta"]);
  expect(run(TASKS_ORDER.CREATED)).toEqual(["Gamma", "Beta", "Alpha"]);
  expect(run(TASKS_ORDER.NAME)).toEqual(["Alpha", "Beta", "Gamma"]);
});

test("the List leads with the pins, then each section, one the view leaves empty among them, a sub-task put there among them, a task in one group alone, and every group holds only the tasks that stand", () => {
  const tasks = [
    task("Pinned", { status: TASK_STATUS.TODO }),
    task("Pinned and shipped", { status: TASK_STATUS.DONE }),
    task("Sectioned", { status: TASK_STATUS.TODO, parent: "Loose" }),
    task("Loose", { status: TASK_STATUS.TODO }),
  ];

  const groups = (pinnedFirst: boolean) =>
    drawn(
      tasksListGroups(tasks, {
        filter: NO_TASKS_FILTER,
        display: { ...DEFAULT_LIST_DISPLAY, pinnedFirst },
        pinned: ["Pinned and shipped", "Pinned"],
        sections: [
          { sectionId: "launch", taskIds: ["Pinned", "Sectioned"] },
          { sectionId: "empty", taskIds: ["Pinned and shipped"] },
        ],
        readerId: DEAN,
        personName: () => "",
        members: [],
        now: NOW,
      }),
    );

  expect(groups(true)).toEqual([
    [[TASKS_GROUP.PINNED], ["Pinned"]],
    [["section", "launch"], ["Sectioned"]],
    [["section", "empty"], []],
    [["status", "todo"], ["Loose"]],
  ]);
  expect(groups(false)).toEqual([
    [
      ["status", "todo"],
      ["Pinned", "Loose"],
    ],
  ]);
});

test("the Board stands a column for every status at first, empty ones too, the settled finished in the past week, and by priority where asked; a grouping it cannot drop into is read as status", () => {
  const tasks = [
    task("Urgent", { status: TASK_STATUS.TODO, priority: TASK_PRIORITY.URGENT }),
    task("Unweighed", { status: TASK_STATUS.TODO }),
    task("Dropped", { status: TASK_STATUS.CANCELED, completedAt: NOW - DAY }),
  ];

  const board = (display: Partial<TasksDisplay>) =>
    drawn(
      tasksBoardColumns(tasks, {
        filter: NO_TASKS_FILTER,
        display: { ...DEFAULT_BOARD_DISPLAY, ...display },
        readerId: DEAN,
        personName: () => "",
        members: [],
        now: NOW,
      }),
    );

  expect(board({})).toEqual([
    [["status", "backlog"], []],
    [
      ["status", "todo"],
      ["Urgent", "Unweighed"],
    ],
    [["status", "in-progress"], []],
    [["status", "done"], []],
    [["status", "canceled"], ["Dropped"]],
  ]);
  expect(board({ grouping: TASKS_GROUPING.REPOSITORY })).toEqual(board({}));
  expect(board({ grouping: TASKS_GROUPING.PRIORITY, emptyGroups: false })).toEqual([
    [["priority", "urgent"], ["Urgent"]],
    [
      ["priority", "none"],
      ["Unweighed", "Dropped"],
    ],
  ]);
});

test("the Board and the List at first stand a sub-task only under its parent, alone where the filter leaves every ancestor out, and none in the older count, a loop of parents by its first; Show sub-tasks stands each beside it", () => {
  const tasks = [
    task("Invites", { status: TASK_STATUS.IN_PROGRESS, assignee: MAYA }),
    task("Invite email", { status: TASK_STATUS.TODO, parent: "Invites", assignee: DEAN }),
    task("Invite copy", { status: TASK_STATUS.TODO, parent: "Invite email", assignee: DEAN }),
    task("Old landing", {
      status: TASK_STATUS.DONE,
      parent: "Invites",
      completedAt: NOW - 40 * DAY,
    }),
  ];

  const board = (
    display: Partial<TasksDisplay>,
    filter: TasksFilter = NO_TASKS_FILTER,
    shown: readonly TaskSummary[] = tasks,
  ) =>
    tasksBoardColumns(shown, {
      filter,
      display: { ...DEFAULT_BOARD_DISPLAY, emptyGroups: false, ...display },
      readerId: DEAN,
      personName: () => "",
      members: [],
      now: NOW,
    });

  expect(drawn(board({}))).toEqual([[["status", "in-progress"], ["Invites"]]]);
  expect(board({}).some((column) => column.older !== undefined)).toBe(false);
  expect(
    drawn(board({}, toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.ASSIGNEE, DEAN))),
  ).toEqual([[["status", "todo"], ["Invite email"]]]);

  // Note that a loop of parents, which nothing writes, still stands its first task, as the sidebar's tree does.
  const loop = [
    task("Loop one", { status: TASK_STATUS.TODO, parent: "Loop two" }),
    task("Loop two", { status: TASK_STATUS.TODO, parent: "Loop one" }),
  ];

  expect(drawn(board({}, NO_TASKS_FILTER, loop))).toEqual([[["status", "todo"], ["Loop one"]]]);
  expect(drawn(board({ subTasks: true }))).toEqual([
    [
      ["status", "todo"],
      ["Invite email", "Invite copy"],
    ],
    [["status", "in-progress"], ["Invites"]],
    [["status", "done"], []],
  ]);
});

test("a field's counts say how many tasks hold each value, a task from before priorities as No priority", () => {
  const counts = valueCounts(
    [task("One", { priority: TASK_PRIORITY.HIGH }), task("Two"), task("Three")],
    TASKS_FILTER_FIELD.PRIORITY,
  );

  expect([...counts]).toEqual([
    [TASK_PRIORITY.HIGH, 1],
    [TASK_PRIORITY.NONE, 2],
  ]);
});

test("the completed window keeps the settled finished within it, by when each was finished, a task from an older service by its last save", () => {
  const tasks = [
    task("Open", { status: TASK_STATUS.IN_PROGRESS, updatedAt: NOW - 90 * DAY }),
    task("Shipped Monday", { status: TASK_STATUS.DONE, completedAt: NOW - 2 * DAY }),
    task("Older service, saved Sunday", { status: TASK_STATUS.DONE, updatedAt: NOW - 3 * DAY }),
    // Saved today, but finished ten days ago: when it was finished is what counts.
    task("Shipped last week", {
      status: TASK_STATUS.DONE,
      updatedAt: NOW,
      completedAt: NOW - 10 * DAY,
    }),
    task("Older service, saved in spring", { status: TASK_STATUS.DONE, updatedAt: NOW - 90 * DAY }),
    task("Dropped", { status: TASK_STATUS.CANCELED, completedAt: NOW - 20 * DAY }),
  ];

  const settled = (completed: TasksDisplay["completed"]) =>
    tasksListGroups(tasks, {
      filter: NO_TASKS_FILTER,
      display: { ...DEFAULT_LIST_DISPLAY, order: TASKS_ORDER.NAME, completed },
      pinned: [],
      sections: [],
      readerId: DEAN,
      personName: () => "",
      members: [],
      now: NOW,
    }).map((group) => [headOf(group.head), group.tasks.map((each) => each.name), group.older]);

  expect(settled(COMPLETED_WINDOW.NONE)).toEqual([
    [["status", "in-progress"], ["Open"], undefined],
  ]);
  expect(settled(COMPLETED_WINDOW.PAST_WEEK)).toEqual([
    [["status", "in-progress"], ["Open"], undefined],
    [["status", "done"], ["Older service, saved Sunday", "Shipped Monday"], 2],
    [["status", "canceled"], [], 1],
  ]);
  expect(settled(COMPLETED_WINDOW.PAST_MONTH)).toEqual([
    [["status", "in-progress"], ["Open"], undefined],
    [["status", "done"], ["Older service, saved Sunday", "Shipped last week", "Shipped Monday"], 1],
    [["status", "canceled"], ["Dropped"], undefined],
  ]);
  expect(settled(COMPLETED_WINDOW.ALL)).toEqual([
    [["status", "in-progress"], ["Open"], undefined],
    [
      ["status", "done"],
      [
        "Older service, saved in spring",
        "Older service, saved Sunday",
        "Shipped last week",
        "Shipped Monday",
      ],
      undefined,
    ],
    [["status", "canceled"], ["Dropped"], undefined],
  ]);
});

test("the older count leaves out the tasks the filter does, and a Board column holding only older tasks still counts them", () => {
  const tasks = [
    task("Shipped long ago", { status: TASK_STATUS.DONE, completedAt: NOW - 40 * DAY }),
    task("Shipped long ago, elsewhere", {
      status: TASK_STATUS.DONE,
      repository: "acme/other",
      completedAt: NOW - 40 * DAY,
    }),
  ];

  const filter = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.REPOSITORY, "acme/relay");

  const done = tasksBoardColumns(tasks, {
    filter,
    display: DEFAULT_BOARD_DISPLAY,
    readerId: DEAN,
    personName: () => "",
    members: [],
    now: NOW,
  }).find(
    (column) => column.head.kind === TASKS_GROUP.STATUS && column.head.status === TASK_STATUS.DONE,
  );

  expect([done?.tasks, done?.older]).toEqual([[], 1]);
});

test("a display kept reads over the view's own for whatever it holds, and as the view's own where it holds nothing", () => {
  const offered = TASK_PROPERTY_ORDER;
  expect(keptTasksDisplay({ offered }, DEFAULT_LIST_DISPLAY)).toEqual(DEFAULT_LIST_DISPLAY);
  expect(
    keptTasksDisplay(
      { grouping: TASKS_GROUPING.PRIORITY, completed: COMPLETED_WINDOW.ALL, offered },
      DEFAULT_BOARD_DISPLAY,
    ),
  ).toEqual({
    ...DEFAULT_BOARD_DISPLAY,
    grouping: TASKS_GROUPING.PRIORITY,
    completed: COMPLETED_WINDOW.ALL,
  });
});

test("Made by keeps the tasks a person made by hand or those a coding agent made, a task from before origins as made by hand", () => {
  const tasks = [
    task("By hand"),
    { ...task("By an agent"), origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: "agent-1" } },
  ];

  const byAgents = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.MADE_BY, TASK_MAKER.AGENT);
  expect(listed(tasks, { grouping: TASKS_GROUPING.NONE }, byAgents)).toEqual([
    [["all"], ["By an agent"]],
  ]);
  const byPeople = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.MADE_BY, TASK_MAKER.PERSON);
  expect(listed(tasks, { grouping: TASKS_GROUPING.NONE }, byPeople)).toEqual([
    [["all"], ["By hand"]],
  ]);
  expect([...valueCounts(tasks, TASKS_FILTER_FIELD.MADE_BY)]).toEqual([
    [TASK_MAKER.PERSON, 1],
    [TASK_MAKER.AGENT, 1],
  ]);
});

test("an Assignee filter keeps the tasks assigned to the members chosen, No assignee keeping those assigned to no one, whoever created them", () => {
  const tasks = [
    task("Maya's, made by Dean", { creator: DEAN, assignee: MAYA }),
    task("Dean's own", { creator: DEAN, assignee: DEAN }),
    task("Nobody's", { creator: MAYA }),
  ];

  const maya = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.ASSIGNEE, MAYA);

  expect(listed(tasks, { grouping: TASKS_GROUPING.NONE }, maya)).toEqual([
    [["all"], ["Maya's, made by Dean"]],
  ]);
  expect(
    listed(
      tasks,
      { grouping: TASKS_GROUPING.NONE, order: TASKS_ORDER.NAME },
      toggledFilter(maya, TASKS_FILTER_FIELD.ASSIGNEE, null),
    ),
  ).toEqual([[["all"], ["Maya's, made by Dean", "Nobody's"]]]);
  expect([...valueCounts(tasks, TASKS_FILTER_FIELD.ASSIGNEE)]).toEqual([
    [MAYA, 1],
    [DEAN, 1],
    [null, 1],
  ]);
});

test("grouped by assignee the reader's own run first, then teammates' by name, then No assignee last; with empty groups every member and No assignee stand, narrowed to an Assignee filter", () => {
  const tasks = [
    task("Maya's", { assignee: MAYA }),
    task("Nobody's"),
    task("Arlo's", { assignee: ARLO }),
    task("Dean's", { assignee: DEAN, creator: MAYA }),
  ];

  const grouped = (display: Partial<TasksDisplay>, filter: TasksFilter = NO_TASKS_FILTER) =>
    drawn(
      tasksListGroups(tasks, {
        filter,
        display: { ...DEFAULT_LIST_DISPLAY, grouping: TASKS_GROUPING.ASSIGNEE, ...display },
        pinned: [],
        sections: [],
        readerId: DEAN,
        personName: (userId) => NAMES.get(userId) ?? "",
        members: [MAYA, DEAN, ZOE],
        now: NOW,
      }),
    );

  expect(grouped({})).toEqual([
    [["assignee", DEAN], ["Dean's"]],
    [["assignee", ARLO], ["Arlo's"]],
    [["assignee", MAYA], ["Maya's"]],
    [["assignee", null], ["Nobody's"]],
  ]);
  expect(grouped({ emptyGroups: true }).map(([head]) => head)).toEqual([
    ["assignee", DEAN],
    ["assignee", ARLO],
    ["assignee", MAYA],
    ["assignee", ZOE],
    ["assignee", null],
  ]);
  const mine = toggledFilter(NO_TASKS_FILTER, TASKS_FILTER_FIELD.ASSIGNEE, DEAN);
  expect(
    grouped({ emptyGroups: true }, toggledFilter(mine, TASKS_FILTER_FIELD.ASSIGNEE, null)),
  ).toEqual([
    [["assignee", DEAN], ["Dean's"]],
    [["assignee", null], ["Nobody's"]],
  ]);
});

test("the Board stands a column for each assignee where asked, the reader's first and No assignee last, an empty one for each member where empty columns stand", () => {
  const tasks = [task("Maya's", { assignee: MAYA }), task("Nobody's")];

  const board = (emptyGroups: boolean) =>
    drawn(
      tasksBoardColumns(tasks, {
        filter: NO_TASKS_FILTER,
        display: { ...DEFAULT_BOARD_DISPLAY, grouping: TASKS_GROUPING.ASSIGNEE, emptyGroups },
        readerId: DEAN,
        personName: (userId) => NAMES.get(userId) ?? "",
        members: [DEAN, MAYA],
        now: NOW,
      }),
    );

  expect(board(false)).toEqual([
    [["assignee", MAYA], ["Maya's"]],
    [["assignee", null], ["Nobody's"]],
  ]);
  expect(board(true)).toEqual([
    [["assignee", DEAN], []],
    [["assignee", MAYA], ["Maya's"]],
    [["assignee", null], ["Nobody's"]],
  ]);
});

test("the Board stands a column for each Manager where asked, by name and No Manager last, an empty one for each Manager offered where empty columns stand, one archived since taking no drop, and a Manager filter keeps those under the Managers chosen", () => {
  const face = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL };
  const rollout = { agentId: "manager-rollout", name: "Rollout", face };
  // Note that a Manager archived since is offered no more, yet still heads the tasks under it, by the name they carry.
  const ancient = { agentId: "manager-ancient", name: "Ancient", face };

  const tasks = [
    { ...task("Invites"), manager: rollout },
    { ...task("Ledger"), manager: ancient },
    task("Loose"),
  ];

  const board = (emptyGroups: boolean, filter: TasksFilter = NO_TASKS_FILTER) =>
    drawn(
      tasksBoardColumns(tasks, {
        filter,
        display: { ...DEFAULT_BOARD_DISPLAY, grouping: TASKS_GROUPING.MANAGER, emptyGroups },
        readerId: DEAN,
        personName: (userId) => NAMES.get(userId) ?? "",
        members: [],
        managers: [rollout, { agentId: "manager-billing", name: "Billing desk" }],
        now: NOW,
      }),
    );

  expect(board(false)).toEqual([
    [["manager", "manager-ancient"], ["Ledger"]],
    [["manager", "manager-rollout"], ["Invites"]],
    [["manager", null], ["Loose"]],
  ]);

  // Note that only No Manager and the Managers offered take a task dropped on them, since the service refuses one archived since.
  const offered = tasksBoardColumns(tasks, {
    filter: NO_TASKS_FILTER,
    display: { ...DEFAULT_BOARD_DISPLAY, grouping: TASKS_GROUPING.MANAGER },
    readerId: DEAN,
    personName: () => "",
    members: [],
    managers: [rollout],
    now: NOW,
  }).map(({ head }) => head.kind === TASKS_GROUP.MANAGER && head.offered);

  expect(offered).toEqual([false, true, true]);
  expect(board(true).map(([head]) => head)).toEqual([
    ["manager", "manager-ancient"],
    ["manager", "manager-billing"],
    ["manager", "manager-rollout"],
    ["manager", null],
  ]);

  const underRollout = toggledFilter(
    NO_TASKS_FILTER,
    TASKS_FILTER_FIELD.MANAGER,
    "manager-rollout",
  );

  expect(board(false, toggledFilter(underRollout, TASKS_FILTER_FIELD.MANAGER, null))).toEqual([
    [["manager", "manager-rollout"], ["Invites"]],
    [["manager", null], ["Loose"]],
  ]);
});

test("a display kept before rows offered the assignee draws it, and keeps its creator as it was kept, on or off", () => {
  const without = (left: readonly TaskProperty[], ...out: TaskProperty[]) =>
    left.filter((property) => !out.includes(property));

  const offered = without(TASK_PROPERTY_ORDER, TASK_PROPERTY.ASSIGNEE);
  const listKept = without(offered, TASK_PROPERTY.UPDATED);

  const kept = keptTasksDisplay({ properties: listKept, offered }, DEFAULT_LIST_DISPLAY).properties;
  expect(kept).toContain(TASK_PROPERTY.ASSIGNEE);
  expect(kept).toContain(TASK_PROPERTY.CREATOR);
  expect(kept).not.toContain(TASK_PROPERTY.UPDATED);

  const creatorOff = keptTasksDisplay(
    { properties: without(listKept, TASK_PROPERTY.CREATOR), offered },
    DEFAULT_LIST_DISPLAY,
  ).properties;

  expect(creatorOff).toContain(TASK_PROPERTY.ASSIGNEE);
  expect(creatorOff).not.toContain(TASK_PROPERTY.CREATOR);
});

test("a display kept since rows offered the assignee keeps it off where its reader turned it off", () => {
  const offAgain = keptTasksDisplay(
    {
      properties: DEFAULT_LIST_DISPLAY.properties.filter(
        (property) => property !== TASK_PROPERTY.ASSIGNEE,
      ),
      offered: DEFAULT_LIST_DISPLAY.properties.concat(TASK_PROPERTY.CREATOR),
    },
    DEFAULT_LIST_DISPLAY,
  ).properties;

  expect(offAgain).not.toContain(TASK_PROPERTY.ASSIGNEE);
});

test("a List narrowing folds its columns away one by one, creator, agents, sub-tasks, repository, key, then waiting, so its name keeps its room, and never its chips or its time", () => {
  // The sub-tasks' count stands before the time, as a row draws it.
  const every = Object.values(TASK_PROPERTY).flatMap((property) =>
    property === TASK_PROPERTY.UPDATED ? [LIST_COLUMN.SUB_TASKS, property] : [property],
  );

  const drawn = (width: number) => listPropertiesFitting(every, width);
  const { PRIORITY, KEY, STATUS, WAITING, REPOSITORY, ASSIGNEE, AGENTS, UPDATED } = TASK_PROPERTY;
  const { SUB_TASKS } = LIST_COLUMN;

  expect(drawn(1100)).toEqual(every);
  expect(drawn(910)).toEqual([
    PRIORITY,
    KEY,
    STATUS,
    WAITING,
    REPOSITORY,
    ASSIGNEE,
    AGENTS,
    SUB_TASKS,
    UPDATED,
  ]);
  expect(drawn(810)).toEqual([
    PRIORITY,
    KEY,
    STATUS,
    WAITING,
    REPOSITORY,
    ASSIGNEE,
    SUB_TASKS,
    UPDATED,
  ]);
  expect(drawn(770)).toEqual([PRIORITY, KEY, STATUS, WAITING, REPOSITORY, ASSIGNEE, UPDATED]);
  expect(drawn(700)).toEqual([PRIORITY, KEY, STATUS, WAITING, ASSIGNEE, UPDATED]);
  expect(drawn(560)).toEqual([PRIORITY, STATUS, WAITING, ASSIGNEE, UPDATED]);
  expect(drawn(480)).toEqual([PRIORITY, STATUS, ASSIGNEE, UPDATED]);
  expect(drawn(300)).toEqual([PRIORITY, STATUS, ASSIGNEE, UPDATED]);
});

test("a List folds only for the columns its display draws, so one drawing few keeps them where one drawing all would fold", () => {
  const { PRIORITY, STATUS, AGENTS, UPDATED } = TASK_PROPERTY;
  const few = [PRIORITY, STATUS, AGENTS, UPDATED];

  expect(listPropertiesFitting(DEFAULT_LIST_DISPLAY.properties, 880)).toEqual(
    DEFAULT_LIST_DISPLAY.properties,
  );
  expect(listPropertiesFitting(few, 600)).toEqual(few);
  expect(listPropertiesFitting(Object.values(TASK_PROPERTY), 600)).not.toContain(AGENTS);
});
