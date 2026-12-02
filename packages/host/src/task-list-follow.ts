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
  followTakingRows,
  LIVE_GONE,
  type LiveBroken,
  type LiveFailure,
  restarting,
  type SyncStanding,
  type TxWait,
} from "./live-follow.js";

/**
 * task-list-follow.ts -- the task list followed by sync id over the service's held poll, each answer's rows taken the moment its poll answers.
 *
 * The read is fetched from the service and followed by sync id
 * (`live-follow.ts`, `LIVE_POLL.SYNC`): its first answer, and any while it
 * is too far behind, is every plan and agent whole, unless the list drawn
 * stands at a sync id, kept on disk at a launch (`local-rows.ts`) or
 * answered since, which each read it starts asks past instead, and each
 * poll after is
 * held until something moves past the id the last answer named, and
 * answered only the rows that moved, with the ids of those that stand no
 * longer. A whole answer may come a page at a time, each page's rows
 * joined onto the list and the last letting go every row no page carried
 * (`SyncStanding`). The rows are decoded where they arrive and handed on with where
 * the answer stands (`task-list-collections.ts` joins them and builds the
 * list), before the follow carries the answer's txids on to a write waiting
 * for them (`followTakingRows`), so a write confirmed on the list finds its
 * rows already taken.
 *
 * A read the service did not answer is asked for again, and a follow that
 * stops for good started again, after `LIVE_RESTART`. Each says so as it
 * happens: an unanswered read as `failed`, a broken follow or a second
 * poll failed in a row as `behind`, until the next rows are taken. A read
 * refused because the session is no longer the account the follow started
 * for ends the follow, which the next sign-in starts again.
 */

/** The parts of the list's read whose rows are taken, and counted where its reading drops any. */
const TASK_LIST_PARTS = ["tasks", "agents"] as const;

/** The list's rows decoded a slice at a time, since a busy account's whole list runs to thousands of agents (`liveRowsInSlices`). */
const TASK_LIST_ROWS = liveRowsInSlices(TASK_LIST_READ.parts);

/** What an answer says beside its rows (`TASK_LIST_READ.beside`). */
type TaskListBeside = Pick<TaskListLiveAnswer, "taskWorkspaces" | "liveSince">;

/** A read as the follow asks for it, its rows inline; a failure where the service answered none, `gone` where it never will again. */
type Sealed = TaskListLiveAnswer | LiveFailure;

export interface TaskListFollowDependencies {
  /** The read with its rows inline, fetched from the service, past the sync id named, whole where it is empty or none, or the page of a whole answer named. */
  readonly live: (sync: string | undefined, page?: string) => Effect.Effect<Sealed>;
  /**
   * The sync id the list already drawn stands at, as the entity store kept
   * it or the last answer taken left it, which each read the follow starts
   * asks past; none where the list is read whole. Note that it is read at
   * each start, because a follow started again after a failed read, a wake,
   * or the connection coming back holds every row it held, and reading the
   * list whole for them cost a busy account's service seconds.
   */
  readonly from?: () => string | undefined;
  /** Takes each answer's rows, both parts, decoded, as its poll answers, with where it stands by sync id and what it says beside them: the workspaces holding any task and the instant its live set was bound at, where it says. */
  readonly take: (
    rows: TaskListLiveRows,
    standing?: SyncStanding,
    beside?: TaskListBeside,
  ) => Effect.Effect<void>;
  /** That the list could not be read, each time a read goes unanswered, with what failed beneath it where the client said; the list already drawn stands. */
  readonly failed: (cause: FailureFacts | undefined) => void;
  /**
   * That the list drawn may be behind what the service holds: a second poll
   * failed in a row and is asked again, or the follow broke and is read
   * again after `LIVE_RESTART`. The next rows taken are caught up.
   */
  readonly behind: () => void;
  /** Hears the list's wait for a write's transaction where it has one, and none once it is let go. */
  readonly onTxWait?: (wait: TxWait | undefined) => void;
  /** Hears each part of an answer whose reading left rows out, since they did not decode, and how many (`live-follow.ts`). */
  readonly dropped?: (part: "tasks" | "agents", count: number) => void;
}

/** The rows each answer carries taken as its poll answers (`followTakingRows`), with where it stands by sync id and what it says beside them, for as long as the follow stands; it fails where the read is gone or a first row does not decode. */
function followRows(
  dependencies: TaskListFollowDependencies,
  first: TaskListLiveAnswer,
): Effect.Effect<void, LiveBroken> {
  const { onTxWait, behind, dropped } = dependencies;

  // Note that the issues part, which answers no rows and a released desktop alone follows, is followed as every part is, though this build reads none of it.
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
      },
      behind,
      ...(onTxWait === undefined ? undefined : { onTxWait }),
    },
    first,
    TASK_LIST_ROWS,
    (rows, standing, read) => {
      for (const [part, count] of droppedParts(TASK_LIST_PARTS, read, rows)) dropped?.(part, count);

      return dependencies.take(rows, standing, {
        ...(read.taskWorkspaces === undefined
          ? undefined
          : { taskWorkspaces: read.taskWorkspaces }),
        ...(read.liveSince === undefined ? undefined : { liveSince: read.liveSince }),
      });
    },
  );
}

/** The task list, followed live until interrupted or until the service says it never will again. */
export function followTaskList(dependencies: TaskListFollowDependencies): Effect.Effect<void> {
  const attempt = Effect.gen(function* () {
    const sealed = yield* dependencies.live(dependencies.from?.() ?? "");

    if ("failure" in sealed) {
      if (sealed.gone === true) return false;
      dependencies.failed(sealed.cause);

      return true;
    }

    // A read the service refused for good, as one under another session, ends the follow rather than starting it again.
    const gone = yield* followRows(dependencies, sealed).pipe(
      Effect.as(false),
      Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
    );

    // A follow that broke draws the list it had until it is read again, so it says the list may be behind.
    if (!gone) dependencies.behind();

    return !gone;
  });

  return restarting(attempt);
}
