import type { ListedAgent } from "@repo/features/agent-wire";
import type { ListedPullRequest, TaskPullRequests, TaskSummary } from "@repo/features/task-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { keepIdentity } from "@repo/wire";
import { BasicIndex, type Collection, type CollectionConfig, createCollection } from "@tanstack/db";
import type {
  TaskListDelivery,
  TaskListPagesHeard,
  TaskListPartMoved,
  TaskListRowsWanted,
} from "./app-state.js";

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
  readonly lay: (rows: readonly Row[]) => void;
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
    lay: (laid) => {
      const first = held === undefined;
      const rows = held ?? new Map<string, Row>();
      const next = new Set(laid.map(part.keyOf));
      const gone = [...rows].filter(([key]) => !next.has(key));

      for (const [key] of gone) rows.delete(key);
      held = rows;
      changed({ written: written(rows, laid), gone: gone.map(([, row]) => row) }, first);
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

interface TaskListPaging {
  readonly complete: () => boolean;
  readonly answered: () => number;
  readonly listen: (heard: () => void) => () => void;
  readonly want: (wanted: TaskListRowsWanted) => number;
  readonly landed: (wanted: TaskListRowsWanted, then: () => void) => () => void;
}

export interface TaskListCollections {
  readonly tasks: Collection<TaskSummary, string>;
  readonly agents: Collection<ListedAgent, string>;
  readonly taskPullRequests: Collection<TaskPullRequests, string>;
  readonly agentPullRequests: Collection<ListedPullRequest, string>;
  readonly paging: TaskListPaging;
}

export interface TaskListAsks {
  readonly page: (ask: number) => void;
  readonly want: (ask: number, wanted: TaskListRowsWanted) => void;
  readonly afterPaint: (then: () => void) => () => void;
}

export interface TaskListFollowing {
  readonly collections: TaskListCollections;
  readonly write: (version: number, lists: TaskListParts, pages?: TaskListPagesHeard) => void;
  readonly loaded: (loaded: boolean) => void;
  readonly deliver: (delivery: TaskListDelivery) => void;
  readonly trouble: (cause: unknown) => void;
  readonly index: () => boolean;
  readonly stop: () => void;
}

const ALL_PAGES: TaskListPagesHeard = { more: false, answered: 0 };

const NO_ASKS: TaskListAsks = {
  page: () => undefined,
  want: () => undefined,
  afterPaint: () => () => undefined,
};

interface TaskListPager {
  readonly paging: TaskListPaging;
  readonly heard: (pages: TaskListPagesHeard) => void;
  readonly loaded: (loaded: boolean) => void;
  readonly stop: () => void;
}

function taskListPager(asks: TaskListAsks): TaskListPager {
  const listeners = new Set<() => void>();
  const wantedAt = new Map<string, number>();
  let more = true;
  let answered = 0;
  let asked = 0;
  let pageAsk: number | undefined;
  let loaded = false;
  let cancel: (() => void) | undefined;

  const askPage = (): void => {
    cancel = undefined;

    if (!more || !loaded) return;
    asked += 1;
    pageAsk = asked;
    asks.page(asked);
  };

  const consider = (): void => {
    const waiting = pageAsk !== undefined && answered < pageAsk;

    if (!more || !loaded || waiting || cancel !== undefined) return;
    cancel = asks.afterPaint(askPage);
  };

  const keyAsk = (keys: readonly string[]): number =>
    keys.reduce((latest, key) => Math.max(latest, wantedAt.get(key) ?? 0), 0);

  const want = (wanted: TaskListRowsWanted): number => {
    if (!more) return answered;

    const fresh = {
      agentIds: wanted.agentIds.filter((id) => !wantedAt.has(id)),
      agentsOfTasks: wanted.agentsOfTasks.filter((id) => !wantedAt.has(id)),
    };

    if (fresh.agentIds.length + fresh.agentsOfTasks.length > 0) {
      asked += 1;

      for (const key of [...fresh.agentIds, ...fresh.agentsOfTasks]) wantedAt.set(key, asked);
      asks.want(asked, fresh);
    }

    return keyAsk([...wanted.agentIds, ...wanted.agentsOfTasks]);
  };

  const landed = (wanted: TaskListRowsWanted, then: () => void): (() => void) => {
    const ask = want(wanted);
    const answer = (): boolean => !more || answered >= ask;

    if (answer()) {
      then();

      return () => undefined;
    }

    const heard = (): void => {
      if (!answer()) return;
      listeners.delete(heard);
      then();
    };

    listeners.add(heard);

    return () => {
      listeners.delete(heard);
    };
  };

  return {
    paging: {
      complete: () => !more,
      answered: () => answered,
      listen: (heard) => {
        listeners.add(heard);

        return () => {
          listeners.delete(heard);
        };
      },
      want,
      landed,
    },
    heard: (pages) => {
      const moved = pages.more !== more || pages.answered !== answered;
      more = pages.more;
      answered = Math.max(answered, pages.answered);

      if (!more) wantedAt.clear();

      if (moved) for (const heard of listeners) heard();
      consider();
    },
    loaded: (now) => {
      loaded = now;
      consider();
    },
    stop: () => {
      cancel?.();
      cancel = undefined;
      listeners.clear();
    },
  };
}

export function taskListFollowing(asks: TaskListAsks = NO_ASKS): TaskListFollowing {
  let version = -1;
  let laid = false;
  let early: TaskListDelivery[] = [];

  const feeds = {
    tasks: partFeed(TASKS_PART),
    taskAgents: partFeed(AGENTS_PART),
    taskPullRequests: partFeed(TASK_PULL_REQUESTS_PART),
    agentPullRequests: partFeed(AGENT_PULL_REQUESTS_PART),
  };

  const pager = taskListPager(asks);

  const lists = {
    tasks: createCollection(partCollectionOptions(TASKS_PART, feeds.tasks)),
    agents: createCollection(partCollectionOptions(AGENTS_PART, feeds.taskAgents)),
    taskPullRequests: createCollection(
      partCollectionOptions(TASK_PULL_REQUESTS_PART, feeds.taskPullRequests),
    ),
    agentPullRequests: createCollection(
      partCollectionOptions(AGENT_PULL_REQUESTS_PART, feeds.agentPullRequests),
    ),
  };

  const collections: TaskListCollections = { ...lists, paging: pager.paging };

  const unbuilt = [
    () => collections.tasks.createIndex((task) => task.id, CODE_UNIT_INDEX),
    () => collections.tasks.createIndex((task) => task.parentTaskId, CODE_UNIT_INDEX),
    () => collections.agents.createIndex((agent) => agent.taskId, CODE_UNIT_INDEX),
  ];

  const current = (at: number): boolean => {
    if (at < version) return false;
    version = at;

    for (const feed of Object.values(feeds)) feed.heal();

    return true;
  };

  const lay = (view: TaskListParts): void => {
    laid = true;
    feeds.tasks.lay(view.tasks);
    feeds.taskAgents.lay(view.taskAgents ?? []);
    feeds.taskPullRequests.lay(view.taskPullRequests ?? []);
    feeds.agentPullRequests.lay(view.agentPullRequests ?? []);
  };

  const moveIn = (move: TaskListPartMoved): void => {
    const field = move.key[0];

    if (field === undefined || !Object.hasOwn(feeds, field)) return;
    // SAFETY: `field` is an own key of `feeds`, checked above, and a part's rows cross as the rows of its own field (`HOST_READ_SLICE`'s `tasks`), so the feed takes them as its own.
    const feed = feeds[field as keyof typeof feeds] as PartFeed<object>;

    if ("value" in move) {
      // SAFETY: a part's key crossing whole carries its list of rows, or null where the part is gone (`HOST_READ_SLICE`'s `tasks`).
      feed.lay((move.value ?? []) as readonly object[]);
    } else feed.move(move.rows, move.ids);
  };

  const take = (delivery: TaskListDelivery): void => {
    if (!current(delivery.version)) return;

    if (delivery.whole !== undefined) lay(delivery.whole);
    else for (const move of delivery.moved ?? []) moveIn(move);
    pager.heard({ more: delivery.more === true, answered: delivery.answered ?? 0 });
  };

  const takeEarly = (): void => {
    const waiting = early;
    early = [];

    for (const delivery of waiting) take(delivery);
  };

  return {
    collections,
    write: (at, parts, pages = ALL_PAGES) => {
      if (!current(at)) return;
      lay(parts);
      pager.heard(pages);
      takeEarly();
    },
    loaded: pager.loaded,
    deliver: (delivery) => {
      if (!laid && delivery.whole === undefined) {
        early.push(delivery);

        return;
      }

      take(delivery);
      takeEarly();
    },
    trouble: (cause) => {
      for (const feed of Object.values(feeds)) feed.trouble(cause);
    },
    index: () => {
      unbuilt.shift()?.();

      return unbuilt.length > 0;
    },
    stop: () => {
      pager.stop();

      for (const collection of Object.values(lists)) void collection.cleanup({ dependents: true });
    },
  };
}

const INDEX_QUIET_MS = 1_000;

const INDEX_LATEST_MS = 30_000;

export interface TaskListIndexSeams {
  readonly answered: () => boolean;
  readonly hearAnswer: (heard: () => void) => () => void;
  readonly hearMoves: (heard: () => void) => () => void;
  readonly after: (ms: number, then: () => void) => () => void;
  readonly whenIdle: (then: () => void) => () => void;
}

export function indexWhenSettled(index: () => boolean, seams: TaskListIndexSeams): () => void {
  let answered = false;
  let started = false;
  let hearing = true;
  let cancelQuiet: (() => void) | undefined;
  let cancelIdle: (() => void) | undefined;

  const build = (): void => {
    cancelIdle = index() ? seams.whenIdle(build) : undefined;
  };

  const moved = (): void => {
    if (!answered || started) return;
    cancelQuiet?.();
    cancelQuiet = seams.after(INDEX_QUIET_MS, start);
  };

  const answer = (): void => {
    if (answered) return;
    answered = true;
    moved();
  };

  const stopAnswer = seams.hearAnswer(() => {
    if (seams.answered()) answer();
  });

  const stopMoves = seams.hearMoves(moved);
  const cancelLatest = seams.after(INDEX_LATEST_MS, start);

  const stopHearing = (): void => {
    if (!hearing) return;
    hearing = false;
    stopAnswer();
    stopMoves();
    cancelLatest();
    cancelQuiet?.();
  };

  function start(): void {
    if (started) return;
    started = true;
    stopHearing();
    cancelIdle = seams.whenIdle(build);
  }

  if (seams.answered()) answer();

  return () => {
    stopHearing();
    cancelIdle?.();
  };
}
