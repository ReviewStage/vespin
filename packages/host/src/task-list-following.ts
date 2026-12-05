import type { ListedAgent } from "@repo/features/agent-wire";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import {
  isTaskSettled,
  type ListedPullRequest,
  type TaskPullRequests,
  type TaskSummary,
} from "@repo/features/task-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { keepIdentity } from "@repo/wire";
import { BasicIndex, type Collection, type CollectionConfig, createCollection } from "@tanstack/db";
import type { TaskListDelivery, TaskListPartMoved } from "./app-state.js";

interface RowWritten<Row> {
  readonly row: Row;
  readonly held: boolean;
}

interface PartChange<Row> {
  readonly written: readonly RowWritten<Row>[];
  readonly gone: readonly Row[];
}

const CODE_UNIT_COLLATION = { stringSort: "lexical" } as const;

const CODE_UNIT_INDEX = {
  indexType: BasicIndex,
  options: { compareOptions: { direction: "asc", nulls: "first", ...CODE_UNIT_COLLATION } },
} as const;

const FEED_TOLD = {
  CHANGE: "change",
  TROUBLE: "trouble",
  HEALTHY: "healthy",
} as const;

type FeedTold<Row> =
  | { readonly kind: typeof FEED_TOLD.CHANGE; readonly change: PartChange<Row> }
  | { readonly kind: typeof FEED_TOLD.TROUBLE; readonly cause: unknown }
  | { readonly kind: typeof FEED_TOLD.HEALTHY };

interface TaskListPart<Row extends object> {
  readonly id: string;
  readonly field: "tasks" | "taskAgents" | "taskPullRequests" | "agentPullRequests";
  readonly keyOf: (row: Row) => string;
}

interface PartFeed<Row extends object> {
  readonly held: () => ReadonlyMap<string, Row> | undefined;
  readonly listen: (hear: (told: FeedTold<Row>) => void) => () => void;
  readonly move: (rows: readonly Row[], ids: readonly string[] | undefined) => void;
  readonly trouble: (cause: unknown) => void;
  readonly heal: () => void;
}

const TASKS_PART: TaskListPart<TaskSummary> = {
  id: "task-list-tasks",
  field: "tasks",
  keyOf: (task) => task.id,
};

const AGENTS_PART: TaskListPart<ListedAgent> = {
  id: "task-list-agents",
  field: "taskAgents",
  keyOf: (agent) => agent.id,
};

const TASK_PULL_REQUESTS_PART: TaskListPart<TaskPullRequests> = {
  id: "task-list-task-pull-requests",
  field: "taskPullRequests",
  keyOf: (listed) => listed.taskId,
};

const AGENT_PULL_REQUESTS_PART: TaskListPart<ListedPullRequest> = {
  id: "task-list-agent-pull-requests",
  field: "agentPullRequests",
  keyOf: (listed) => listed.agentId,
};

function partFeed<Row extends object>(part: TaskListPart<Row>): PartFeed<Row> {
  let held: Map<string, Row> | undefined;
  let troubled = false;
  const listeners = new Set<(told: FeedTold<Row>) => void>();

  const tell = (told: FeedTold<Row>): void => {
    for (const hear of listeners) hear(told);
  };

  const written = (rows: Map<string, Row>, laid: readonly Row[]): RowWritten<Row>[] =>
    laid.flatMap((row) => {
      const was = rows.get(part.keyOf(row));
      const kept = was === undefined ? row : keepIdentity(was, row);

      if (kept === was) return [];
      rows.set(part.keyOf(row), kept);

      return [{ row: kept, held: was !== undefined }];
    });

  const changed = (change: PartChange<Row>, first: boolean): void => {
    if (!first && change.written.length === 0 && change.gone.length === 0) return;
    tell({ kind: FEED_TOLD.CHANGE, change });
  };

  return {
    held: () => held,
    listen: (hear) => {
      listeners.add(hear);

      return () => {
        listeners.delete(hear);
      };
    },
    move: (moved, ids) => {
      const first = held === undefined;
      const rows = held ?? new Map<string, Row>();
      const kept = ids === undefined ? undefined : new Set(ids);
      const gone = kept === undefined ? [] : [...rows].filter(([key]) => !kept.has(key));

      for (const [key] of gone) rows.delete(key);
      held = rows;
      changed({ written: written(rows, moved), gone: gone.map(([, row]) => row) }, first);
    },
    trouble: (cause) => {
      troubled = true;
      tell({ kind: FEED_TOLD.TROUBLE, cause });
    },
    heal: () => {
      if (!troubled) return;
      troubled = false;
      tell({ kind: FEED_TOLD.HEALTHY });
    },
  };
}

function partCollectionOptions<Row extends object>(
  part: TaskListPart<Row>,
  feed: PartFeed<Row>,
): CollectionConfig<Row, string> {
  return {
    id: part.id,
    getKey: part.keyOf,
    startSync: true,
    gcTime: Infinity,
    defaultStringCollation: CODE_UNIT_COLLATION,
    sync: {
      rowUpdateMode: "full",
      sync: ({ begin, write, commit, markReady, reportError, reportHealthy }) => {
        let ready = false;
        let troubled = false;

        const seed = (rows: ReadonlyMap<string, Row>): void => {
          ready = true;
          begin();

          for (const row of rows.values()) write({ type: "insert", value: row });
          commit();
          markReady();
        };

        const take = (change: PartChange<Row>): void => {
          begin();

          for (const { row, held } of change.written) {
            write({ type: held ? "update" : "insert", value: row });
          }

          for (const row of change.gone) write({ type: "delete", value: row });
          commit();
        };

        const stop = feed.listen((told) => {
          if (told.kind === FEED_TOLD.CHANGE) {
            const held = feed.held();

            if (ready) take(told.change);
            else if (held !== undefined) seed(held);

            return;
          }

          if (told.kind === FEED_TOLD.HEALTHY) {
            if (troubled) reportHealthy();
            troubled = false;

            return;
          }

          if (!ready) return;
          troubled = true;
          reportError(told.cause);
        });

        const held = feed.held();

        if (held !== undefined) seed(held);

        return stop;
      },
    },
  };
}

interface PartFeeds {
  readonly tasks: PartFeed<TaskSummary>;
  readonly taskAgents: PartFeed<ListedAgent>;
  readonly taskPullRequests: PartFeed<TaskPullRequests>;
  readonly agentPullRequests: PartFeed<ListedPullRequest>;
}

type PartField = keyof PartFeeds;

interface PartLaid<Row> {
  readonly rows: readonly Row[];
  readonly ids: readonly string[] | undefined;
}

interface LaidParts {
  readonly tasks?: PartLaid<TaskSummary> | undefined;
  readonly taskAgents?: PartLaid<ListedAgent> | undefined;
  readonly taskPullRequests?: PartLaid<TaskPullRequests> | undefined;
  readonly agentPullRequests?: PartLaid<ListedPullRequest> | undefined;
}

interface PartSplit<Row> {
  readonly first: PartLaid<Row> | undefined;
  readonly later: readonly Row[];
}

type FiledRows = { [Field in PartField]?: PartLaid<object> };

type LaterRows = readonly [PartField, readonly object[]];

interface HistoryQueue {
  readonly take: (rows: number) => LaidParts;
  readonly left: () => boolean;
}

interface SlicedLanding {
  readonly landing: TaskListLanding;
  readonly first: LaidParts;
  readonly later: HistoryQueue;
}

const PART_FIELDS: readonly PartField[] = [
  TASKS_PART.field,
  AGENTS_PART.field,
  TASK_PULL_REQUESTS_PART.field,
  AGENT_PULL_REQUESTS_PART.field,
];

const PARTS_BY_FIELD = {
  tasks: TASKS_PART,
  taskAgents: AGENTS_PART,
  taskPullRequests: TASK_PULL_REQUESTS_PART,
  agentPullRequests: AGENT_PULL_REQUESTS_PART,
} as const satisfies { readonly [Field in PartField]: TaskListPart<never> };

const SLICED_PAST_ROWS = 600;

const SLICE_BUDGET_MILLIS = 5;

const SLICE_ROWS_FIRST = 100;

const SLICE_ROWS_FEWEST = 20;

const SLICE_ROWS_MOST = 2400;

const STANDING_MARGIN_MILLIS = 24 * 60 * 60 * 1000;

function feedOf(feeds: PartFeeds, field: PartField): PartFeed<object> {
  // SAFETY: a field's feed is handed only that field's laid rows, which `LaidParts` types alike, so it never takes another part's rows.
  return feeds[field] as PartFeed<object>;
}

function isPartField(field: string): field is PartField {
  return Object.hasOwn(PARTS_BY_FIELD, field);
}

function wholePart<Row extends object>(
  part: TaskListPart<Row>,
  rows: readonly Row[],
): PartLaid<Row> {
  return { rows, ids: rows.map(part.keyOf) };
}

function laidWhole(view: TaskListParts): LaidParts {
  return {
    tasks: wholePart(TASKS_PART, view.tasks),
    taskAgents: wholePart(AGENTS_PART, view.taskAgents ?? []),
    taskPullRequests: wholePart(TASK_PULL_REQUESTS_PART, view.taskPullRequests ?? []),
    agentPullRequests: wholePart(AGENT_PULL_REQUESTS_PART, view.agentPullRequests ?? []),
  };
}

function laidMoved(moves: readonly TaskListPartMoved[]): LaidParts {
  const parts: FiledRows = {};

  for (const move of moves) {
    const field = move.key[0];

    if (field === undefined || !isPartField(field)) continue;

    if (!("value" in move)) {
      parts[field] = { rows: move.rows, ids: move.ids };

      continue;
    }

    // SAFETY: the part is the field's own, so its key reads that field's rows.
    const part = PARTS_BY_FIELD[field] as TaskListPart<object>;
    // SAFETY: a part's key crossing whole carries its list of rows, or null where the part is gone (`HOST_READ_SLICE`'s `tasks`).
    parts[field] = wholePart(part, (move.value ?? []) as readonly object[]);
  }

  return laidOf(parts);
}

function rowsAfter<Row extends object>(
  part: TaskListPart<Row>,
  held: ReadonlyMap<string, Row> | undefined,
  laid: PartLaid<Row> | undefined,
): Iterable<Row> {
  if (laid === undefined) return held?.values() ?? [];

  if (held === undefined || held.size === 0) return laid.rows;
  const rows = new Map(held);

  if (laid.ids !== undefined) {
    const kept = new Set(laid.ids);

    for (const key of rows.keys()) if (!kept.has(key)) rows.delete(key);
  }

  for (const row of laid.rows) rows.set(part.keyOf(row), row);

  return rows.values();
}

function standingTasksOf(
  tasks: Iterable<TaskSummary>,
  agents: Iterable<ListedAgent>,
  since: number,
): ReadonlySet<string> {
  const parents = new Map<string, string | undefined>();
  const below = new Map<string, string[]>();
  const roots: string[] = [];

  for (const task of tasks) {
    parents.set(task.id, task.parentTaskId);

    if (!isTaskSettled(task.status) || task.pinnedAt !== undefined || task.updatedAt >= since)
      roots.push(task.id);

    if (task.parentTaskId === undefined) continue;
    const siblings = below.get(task.parentTaskId);

    if (siblings === undefined) below.set(task.parentTaskId, [task.id]);
    else siblings.push(task.id);
  }

  for (const agent of agents) {
    if (agent.archivedAt === undefined && agent.taskId !== null && parents.has(agent.taskId))
      roots.push(agent.taskId);
  }

  const tops = new Map<string, string>();

  const topOf = (id: string): string => {
    const path = new Set<string>();
    let highest = id;
    let at: string | undefined = id;

    while (at !== undefined && parents.has(at) && !tops.has(at) && !path.has(at)) {
      path.add(at);
      highest = at;
      at = parents.get(at);
    }

    const top = (at === undefined ? undefined : tops.get(at)) ?? highest;

    for (const each of path) tops.set(each, top);

    return top;
  };

  const standing = new Set<string>();
  const walking = roots.map(topOf);

  for (let id = walking.pop(); id !== undefined; id = walking.pop()) {
    if (standing.has(id)) continue;
    standing.add(id);
    walking.push(...(below.get(id) ?? []));
  }

  return standing;
}

function splitPart<Row extends object>(
  feed: PartFeed<Row>,
  part: TaskListPart<Row>,
  laid: PartLaid<Row> | undefined,
  stands: (row: Row) => boolean,
): PartSplit<Row> {
  if (laid === undefined) return { first: undefined, later: [] };
  const held = feed.held();
  const empty = held === undefined || held.size === 0;
  const first: Row[] = [];
  const later: Row[] = [];

  for (const row of laid.rows) {
    if (stands(row) || (!empty && held.has(part.keyOf(row)))) first.push(row);
    else later.push(row);
  }

  return { first: { rows: first, ids: empty ? undefined : laid.ids }, later };
}

function laidOf(filed: FiledRows): LaidParts {
  // SAFETY: every caller files a field's rows only under that field, from the part they crossed or were split as.
  return filed as LaidParts;
}

function historyQueue(later: readonly LaterRows[]): HistoryQueue {
  let part = 0;
  let at = 0;

  return {
    take: (rows) => {
      const slice: FiledRows = {};
      let room = rows;

      while (room > 0 && part < later.length) {
        const next = later[part];

        if (next === undefined) break;
        const [field, each] = next;
        const taken = each.slice(at, at + room);

        if (taken.length > 0) slice[field] = { rows: taken, ids: undefined };
        at += taken.length;
        room -= taken.length;

        if (at < each.length) continue;
        part += 1;
        at = 0;
      }

      return laidOf(slice);
    },
    left: () => part < later.length,
  };
}

function pacedRows(rows: number, spent: number): number {
  const paced = spent > 0 ? Math.floor((rows * SLICE_BUDGET_MILLIS) / spent) : rows * 2;

  return Math.min(SLICE_ROWS_MOST, Math.max(SLICE_ROWS_FEWEST, Math.min(rows * 2, paced)));
}

function laidRows(parts: LaidParts): number {
  return PART_FIELDS.reduce((rows, field) => rows + (parts[field]?.rows.length ?? 0), 0);
}

function slicedLanding(feeds: PartFeeds, parts: LaidParts, now: number): SlicedLanding | undefined {
  if (laidRows(parts) <= SLICED_PAST_ROWS) return undefined;
  const standingSince = now - TASK_LIVE_WINDOW_MILLIS - STANDING_MARGIN_MILLIS;

  const standingTasks = standingTasksOf(
    rowsAfter(TASKS_PART, feeds.tasks.held(), parts.tasks),
    rowsAfter(AGENTS_PART, feeds.taskAgents.held(), parts.taskAgents),
    standingSince,
  );

  const standingAgents = new Set<string>();

  const taskRows = splitPart(feeds.tasks, TASKS_PART, parts.tasks, (task) =>
    standingTasks.has(task.id),
  );

  const agentRows = splitPart(feeds.taskAgents, AGENTS_PART, parts.taskAgents, (agent) => {
    const stands =
      agent.archivedAt === undefined || (agent.taskId !== null && standingTasks.has(agent.taskId));

    if (stands) standingAgents.add(agent.id);

    return stands;
  });

  const taskPullRequestRows = splitPart(
    feeds.taskPullRequests,
    TASK_PULL_REQUESTS_PART,
    parts.taskPullRequests,
    (listed) => standingTasks.has(listed.taskId),
  );

  const agentPullRequestRows = splitPart(
    feeds.agentPullRequests,
    AGENT_PULL_REQUESTS_PART,
    parts.agentPullRequests,
    (listed) => standingAgents.has(listed.agentId) || standingTasks.has(listed.taskId),
  );

  const later = [
    [TASKS_PART.field, taskRows.later],
    [AGENTS_PART.field, agentRows.later],
    [TASK_PULL_REQUESTS_PART.field, taskPullRequestRows.later],
    [AGENT_PULL_REQUESTS_PART.field, agentPullRequestRows.later],
  ] as const;

  if (later.reduce((rows, [, each]) => rows + each.length, 0) <= SLICED_PAST_ROWS) return undefined;
  const { tasks, taskAgents } = feeds;

  return {
    landing: {
      standingSince,
      standingTasks,
      holdsTask: (id) => tasks.held()?.has(id) === true,
      holdsAgent: (id) => taskAgents.held()?.has(id) === true,
    },
    first: {
      tasks: taskRows.first,
      taskAgents: agentRows.first,
      taskPullRequests: taskPullRequestRows.first,
      agentPullRequests: agentPullRequestRows.first,
    },
    later: historyQueue(later),
  };
}

export interface TaskListCollections {
  readonly tasks: Collection<TaskSummary, string>;
  readonly agents: Collection<ListedAgent, string>;
  readonly taskPullRequests: Collection<TaskPullRequests, string>;
  readonly agentPullRequests: Collection<ListedPullRequest, string>;
}

export interface TaskListFrames {
  readonly next: (run: () => void) => void;
  readonly now: () => number;
  readonly clock: () => number;
}

export interface TaskListLanding {
  readonly standingSince: number;
  readonly standingTasks: ReadonlySet<string>;
  readonly holdsTask: (id: string) => boolean;
  readonly holdsAgent: (id: string) => boolean;
}

export interface TaskListFollowing {
  readonly collections: TaskListCollections;
  readonly write: (version: number, lists: TaskListParts) => void;
  readonly deliver: (delivery: TaskListDelivery) => void;
  readonly trouble: (cause: unknown) => void;
  readonly index: () => void;
  readonly landing: () => TaskListLanding | undefined;
  readonly listenToLanding: (heard: () => void) => () => void;
  readonly stop: () => void;
}

export function taskListFollowing(frames?: TaskListFrames): TaskListFollowing {
  let version = -1;
  let laid = false;
  let indexed = false;
  let stopped = false;
  let early: TaskListDelivery[] = [];
  let landing: TaskListLanding | undefined;
  let history: HistoryQueue | undefined;
  let sliceRows = SLICE_ROWS_FIRST;
  const waiting: (() => void)[] = [];
  const landingHearers = new Set<() => void>();

  const feeds: PartFeeds = {
    tasks: partFeed(TASKS_PART),
    taskAgents: partFeed(AGENTS_PART),
    taskPullRequests: partFeed(TASK_PULL_REQUESTS_PART),
    agentPullRequests: partFeed(AGENT_PULL_REQUESTS_PART),
  };

  const collections: TaskListCollections = {
    tasks: createCollection(partCollectionOptions(TASKS_PART, feeds.tasks)),
    agents: createCollection(partCollectionOptions(AGENTS_PART, feeds.taskAgents)),
    taskPullRequests: createCollection(
      partCollectionOptions(TASK_PULL_REQUESTS_PART, feeds.taskPullRequests),
    ),
    agentPullRequests: createCollection(
      partCollectionOptions(AGENT_PULL_REQUESTS_PART, feeds.agentPullRequests),
    ),
  };

  const current = (at: number): boolean => {
    if (at < version) return false;
    version = at;

    for (const feed of Object.values(feeds)) feed.heal();

    return true;
  };

  const told = (): void => {
    for (const heard of [...landingHearers]) {
      try {
        heard();
      } catch (cause) {
        console.error("A hearer of the task list's landing failed.", cause);
      }
    }
  };

  const landAll = (parts: LaidParts): void => {
    for (const field of PART_FIELDS) {
      const part = parts[field];

      if (part !== undefined) feedOf(feeds, field).move(part.rows, part.ids);
    }
  };

  const drain = (): void => {
    while (landing === undefined && !stopped) {
      const next = waiting.shift();

      if (next === undefined) return;
      next();
    }
  };

  const landSlice = (later: HistoryQueue, clock: () => number): void => {
    const from = clock();
    const slice = later.take(sliceRows);
    landAll(slice);
    sliceRows = pacedRows(laidRows(slice), clock() - from);
  };

  const landNext = (): void => {
    if (stopped || history === undefined || frames === undefined) return;
    landSlice(history, frames.clock);

    if (history.left()) {
      frames.next(landNext);

      return;
    }

    history = undefined;
    landing = undefined;
    drain();
    told();
  };

  const land = (parts: LaidParts): void => {
    const plan = frames === undefined ? undefined : slicedLanding(feeds, parts, frames.now());

    if (plan === undefined) {
      landAll(parts);

      return;
    }

    landing = plan.landing;
    history = plan.later;
    landAll(plan.first);
    frames?.next(landNext);
    told();
  };

  const inOrder = (run: () => void): void => {
    if (landing !== undefined) {
      waiting.push(run);

      return;
    }

    run();
  };

  const lay = (view: TaskListParts): void => {
    laid = true;
    land(laidWhole(view));
  };

  const take = (delivery: TaskListDelivery): void => {
    if (!current(delivery.version)) return;

    if (delivery.whole !== undefined) lay(delivery.whole);
    else land(laidMoved(delivery.moved ?? []));
  };

  const takeEarly = (): void => {
    const held = early;
    early = [];

    for (const delivery of held) inOrder(() => take(delivery));
  };

  return {
    collections,
    write: (at, lists) =>
      inOrder(() => {
        if (!current(at)) return;
        lay(lists);
        takeEarly();
      }),
    deliver: (delivery) => {
      if (!laid && delivery.whole === undefined) {
        early.push(delivery);

        return;
      }

      inOrder(() => {
        take(delivery);
        takeEarly();
      });
    },
    trouble: (cause) => {
      for (const feed of Object.values(feeds)) feed.trouble(cause);
    },
    index: () => {
      if (indexed) return;
      indexed = true;
      collections.tasks.createIndex((task) => task.id, CODE_UNIT_INDEX);
      collections.tasks.createIndex((task) => task.parentTaskId, CODE_UNIT_INDEX);
      collections.agents.createIndex((agent) => agent.taskId, CODE_UNIT_INDEX);
    },
    landing: () => landing,
    listenToLanding: (heard) => {
      landingHearers.add(heard);

      return () => {
        landingHearers.delete(heard);
      };
    },
    stop: () => {
      stopped = true;

      for (const collection of Object.values(collections))
        void collection.cleanup({ dependents: true });
    },
  };
}
