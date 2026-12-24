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

interface RowWrite<Row> {
  readonly type: "insert" | "update" | "delete";
  readonly value: Row;
}

interface RowBatch {
  readonly rows: number;
  readonly commit: () => void;
}

const COMMIT_ROWS = 100;

const CODE_UNIT_COLLATION = { stringSort: "lexical" } as const;

const CODE_UNIT_INDEX = {
  indexType: BasicIndex,
  options: { compareOptions: { direction: "asc", nulls: "first", ...CODE_UNIT_COLLATION } },
} as const;

const FEED_TOLD = {
  CHANGE: "change",
  SETTLED: "settled",
  TROUBLE: "trouble",
  HEALTHY: "healthy",
} as const;

type FeedTold<Row> =
  | { readonly kind: typeof FEED_TOLD.CHANGE; readonly writes: readonly RowWrite<Row>[] }
  | { readonly kind: typeof FEED_TOLD.SETTLED }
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
  readonly lay: (rows: readonly Row[]) => readonly RowBatch[];
  readonly move: (rows: readonly Row[], ids: readonly string[] | undefined) => readonly RowBatch[];
  readonly settle: () => void;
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

  const written = (rows: Map<string, Row>, laid: readonly Row[]): RowWrite<Row>[] =>
    laid.flatMap((row) => {
      const was = rows.get(part.keyOf(row));
      const kept = was === undefined ? row : keepIdentity(was, row);

      if (kept === was) return [];
      rows.set(part.keyOf(row), kept);

      return [{ type: was === undefined ? "insert" : "update", value: kept }];
    });

  const changed = (
    rows: Map<string, Row>,
    laid: readonly Row[],
    gone: readonly [string, Row][],
  ): RowBatch[] => {
    for (const [key] of gone) rows.delete(key);
    held = rows;

    const writes: RowWrite<Row>[] = [
      ...written(rows, laid),
      ...gone.map(([, row]): RowWrite<Row> => ({ type: "delete", value: row })),
    ];

    return Array.from({ length: Math.ceil(writes.length / COMMIT_ROWS) }, (_, at) => {
      const batch = writes.slice(at * COMMIT_ROWS, (at + 1) * COMMIT_ROWS);

      return { rows: batch.length, commit: () => tell({ kind: FEED_TOLD.CHANGE, writes: batch }) };
    });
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
      const rows = held ?? new Map<string, Row>();
      const next = new Set(laid.map(part.keyOf));

      return changed(
        rows,
        laid,
        [...rows].filter(([key]) => !next.has(key)),
      );
    },
    move: (moved, ids) => {
      const rows = held ?? new Map<string, Row>();
      const kept = ids === undefined ? undefined : new Set(ids);

      return changed(
        rows,
        moved,
        kept === undefined ? [] : [...rows].filter(([key]) => !kept.has(key)),
      );
    },
    settle: () => tell({ kind: FEED_TOLD.SETTLED }),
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

        const take = (writes: readonly RowWrite<Row>[]): void => {
          begin();

          for (const each of writes) write(each);
          commit();
        };

        const stop = feed.listen((told) => {
          if (told.kind === FEED_TOLD.CHANGE) {
            take(told.writes);

            return;
          }

          if (told.kind === FEED_TOLD.SETTLED) {
            if (ready || feed.held() === undefined) return;
            ready = true;
            markReady();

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

type TaskListJob = () => Generator<void> | undefined;

interface TaskListQueue {
  readonly run: (job: TaskListJob) => void;
  readonly commit: (batches: readonly RowBatch[]) => Generator<void>;
  readonly stop: () => void;
}

function taskListQueue(): TaskListQueue {
  const jobs: TaskListJob[] = [];
  let running: Generator<void> | undefined;
  let draining = false;
  let committed = 0;
  let stops = 0;
  let nextTurn: ReturnType<typeof setTimeout> | undefined;

  const drain = (): void => {
    if (draining || nextTurn !== undefined) return;
    draining = true;
    committed = 0;

    try {
      while (running !== undefined || jobs.length > 0) {
        running ??= jobs.shift()?.();

        const job = running;

        if (job === undefined) continue;

        const done = job.next().done === true;

        if (running !== job) continue;

        if (done) running = undefined;
        else {
          nextTurn = setTimeout(() => {
            nextTurn = undefined;
            drain();
          }, 0);

          return;
        }
      }
    } finally {
      draining = false;
    }
  };

  return {
    run: (job) => {
      jobs.push(job);
      drain();
    },
    commit: function* (batches) {
      const stopsBefore = stops;

      for (const batch of batches) {
        if (committed + batch.rows > COMMIT_ROWS) yield;

        committed += batch.rows;
        batch.commit();

        if (stops !== stopsBefore) yield;
      }
    },
    stop: () => {
      stops += 1;
      clearTimeout(nextTurn);
      jobs.length = 0;
      running = undefined;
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
  const queue = taskListQueue();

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

  const lay = (view: TaskListParts): RowBatch[] => {
    laid = true;

    return [
      ...feeds.tasks.lay(view.tasks),
      ...feeds.taskAgents.lay(view.taskAgents ?? []),
      ...feeds.taskPullRequests.lay(view.taskPullRequests ?? []),
      ...feeds.agentPullRequests.lay(view.agentPullRequests ?? []),
    ];
  };

  const moveIn = (move: TaskListPartMoved): readonly RowBatch[] => {
    const field = move.key[0];

    if (field === undefined || !Object.hasOwn(feeds, field)) return [];
    // SAFETY: `field` is an own key of `feeds`, checked above, and a part's rows cross as the rows of its own field (`HOST_READ_SLICE`'s `tasks`), so the feed takes them as its own.
    const feed = feeds[field as keyof typeof feeds] as PartFeed<object>;

    if ("value" in move) {
      // SAFETY: a part's key crossing whole carries its list of rows, or null where the part is gone (`HOST_READ_SLICE`'s `tasks`).
      return feed.lay((move.value ?? []) as readonly object[]);
    }

    return feed.move(move.rows, move.ids);
  };

  function* apply(batches: readonly RowBatch[], pages: TaskListPagesHeard): Generator<void> {
    yield* queue.commit(batches);

    for (const feed of Object.values(feeds)) feed.settle();
    pager.heard(pages);
  }

  function* take(delivery: TaskListDelivery): Generator<void> {
    if (!current(delivery.version)) return;

    const batches =
      delivery.whole === undefined ? (delivery.moved ?? []).flatMap(moveIn) : lay(delivery.whole);

    yield* apply(batches, { more: delivery.more === true, answered: delivery.answered ?? 0 });
  }

  function* takeEarly(): Generator<void> {
    const waiting = early;
    early = [];

    for (const delivery of waiting) yield* take(delivery);
  }

  return {
    collections,
    write: (at, parts, pages = ALL_PAGES) =>
      queue.run(function* () {
        if (!current(at)) return;
        yield* apply(lay(parts), pages);
        yield* takeEarly();
      }),
    loaded: (loaded) =>
      queue.run(() => {
        pager.loaded(loaded);

        return undefined;
      }),
    deliver: (delivery) =>
      queue.run(function* () {
        if (!laid && delivery.whole === undefined) {
          early.push(delivery);

          return;
        }

        yield* take(delivery);
        yield* takeEarly();
      }),
    trouble: (cause) =>
      queue.run(() => {
        for (const feed of Object.values(feeds)) feed.trouble(cause);

        return undefined;
      }),
    index: () => {
      unbuilt.shift()?.();

      return unbuilt.length > 0;
    },
    stop: () => {
      queue.stop();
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
