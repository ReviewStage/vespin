import type { FailureFacts } from "@repo/features/failure-facts";
import { liveRowsInSlices } from "@repo/features/live-read";
import {
  TASK_LIST_READ,
  type TaskListLiveAnswer,
  type TaskListLiveRows,
} from "@repo/features/task-list-live";
import { Effect } from "effect";
import {
  droppedParts,
  type FirstRead,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveBroken,
  type LiveFailure,
  restarting,
  type SyncStanding,
  type TxWait,
} from "./live-follow.js";

const TASK_LIST_PARTS = ["tasks", "agents"] as const;

const TASK_LIST_ROWS = liveRowsInSlices(TASK_LIST_READ);

type TaskListBeside = Pick<TaskListLiveAnswer, "taskWorkspaces" | "liveSince">;

type Sealed = TaskListLiveAnswer | LiveFailure;

export interface TaskListFollowDependencies {
  readonly live: (sync: string | undefined, page?: string) => Effect.Effect<Sealed>;
  readonly from?: () => string | undefined;
  readonly take: (
    rows: TaskListLiveRows,
    standing?: SyncStanding,
    beside?: TaskListBeside,
  ) => Effect.Effect<void>;
  readonly failed: (cause: FailureFacts | undefined) => void;
  readonly behind: () => void;
  readonly onTxWait?: (wait: TxWait | undefined) => void;
  readonly dropped?: (part: "tasks" | "agents", count: number) => void;
}

function rowsOver<Row extends { readonly id: string }>(
  older: readonly Row[],
  newer: readonly Row[],
  gone: ReadonlySet<string>,
): readonly Row[] {
  const moved = new Set(newer.map((row) => row.id));

  return [...older.filter((row) => !moved.has(row.id) && !gone.has(row.id)), ...newer];
}

function followRows(
  dependencies: TaskListFollowDependencies,
  first: FirstRead<TaskListLiveAnswer>,
): Effect.Effect<void, LiveBroken> {
  const { onTxWait, behind, dropped } = dependencies;

  return followTakingRows<"tasks" | "agents", TaskListLiveRows, TaskListLiveAnswer>(
    {
      poll: (_after, _cursor, sync, page) => dependencies.live(sync, page),
      pages: {
        keysOf: (rows) => [...rows.tasks, ...rows.agents].map((row) => row.id),
        join: (held, page) => ({
          ...page,
          tasks: [...held.tasks, ...page.tasks],
          agents: [...held.agents, ...page.agents],
        }),
        over: (older, newer, gone) => ({
          ...newer,
          tasks: rowsOver(older.tasks, newer.tasks, gone),
          agents: rowsOver(older.agents, newer.agents, gone),
        }),
      },
      decoded: (read, rows) => {
        for (const [part, count] of droppedParts(TASK_LIST_PARTS, read, rows)) {
          dropped?.(part, count);
        }
      },
      behind,
      ...(onTxWait === undefined ? undefined : { onTxWait }),
    },
    first,
    TASK_LIST_ROWS,
    (rows, standing, read) =>
      dependencies.take(rows, standing, {
        ...(read.taskWorkspaces === undefined
          ? undefined
          : { taskWorkspaces: read.taskWorkspaces }),
        ...(read.liveSince === undefined ? undefined : { liveSince: read.liveSince }),
      }),
  );
}

function followSealed(
  dependencies: TaskListFollowDependencies,
  sealed: FirstRead<TaskListLiveAnswer> | LiveFailure,
): Effect.Effect<boolean> {
  if ("failure" in sealed) {
    if (sealed.gone !== true) dependencies.failed(sealed.cause);

    return Effect.succeed(sealed.gone !== true);
  }

  return followRows(dependencies, sealed).pipe(
    Effect.as(false),
    Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
    Effect.map((gone) => {
      if (!gone) dependencies.behind();

      return !gone;
    }),
  );
}

export function followTaskList(dependencies: TaskListFollowDependencies): Effect.Effect<void> {
  const attempt = Effect.suspend(() =>
    firstRead(dependencies.live(dependencies.from?.() ?? "")),
  ).pipe(Effect.flatMap((sealed) => followSealed(dependencies, sealed)));

  return restarting(attempt);
}
