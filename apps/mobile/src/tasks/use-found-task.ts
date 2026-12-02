/**
 * use-found-task.ts -- the task a route names, by its id or by its number in the workspace its link names, found where the phone doesn't hold it, as the panel's link opens one (`@repo/panel`'s `use-tasks-tab.ts`).
 *
 * A number counts within one workspace, so one the held tasks list under
 * that workspace opens at once. Any other number is asked of the service
 * (`TASKS_FIND`), which answers the task's id or that none was found. A task
 * the list doesn't hold opens from its own description read, which
 * `useTaskOverview` follows by its id, so the screen says it's still being
 * sought until that read answers, and Task not found only after. Note that
 * the service's word that no task answers to the number is taken at once,
 * while a find the service never answered is asked again a few times, then
 * stands failed with Try again, rather than kept as Task not found, since a
 * phone off the network would otherwise keep a task it holds out of reach
 * until the app restarts. Where the page holds no row of the task, it
 * stands as a held read does (`@repo/host/held-read`): still sought, never
 * read and failed, the one state that offers Try again, or answered, where
 * Task not found.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import { LINK_DESTINATION, taskNumberOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import type { ActPortClient } from "@repo/host/contract";
import { HELD_STANDING, type HeldStanding, taskListStanding } from "@repo/host/held-read";
import { WINDOW_READ } from "@repo/host/read-window";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { useTaskRow, useTaskWindowRead } from "./task-windows.js";

/** The key a number's find is held under, by the account, the workspace and the number. */
const TASK_BY_NUMBER_QUERY = "task-by-number";

/** How many more times a find the service never answered is asked before the screen gives it up. */
const FIND_RETRIES = 2;

/** Why a find answered nothing: the service was never reached, which says nothing of whether the task stands. */
const FIND_UNANSWERED = "The task's number was not answered.";

/**
 * The task a route names, and where it stands for a page that holds no row
 * of it, as a held read stands (`HELD_STANDING`): still sought (`NEVER`),
 * its number asked of the service, or its own read or the list's not
 * answered yet; answered (`LIVE`), where such a page says Task not found;
 * or failed (`NEVER_FAILED`), with Try again on what failed, the number's
 * find, the task's own read, or the list's. Never kept, since a kept row is
 * drawn.
 */
export type FoundTask =
  | {
      /** The task's id, as the route named it or as the service found its number; none while sought, or where none was found. */
      readonly taskId: string | undefined;
      readonly standing: typeof HELD_STANDING.NEVER | typeof HELD_STANDING.LIVE;
    }
  | {
      readonly taskId: string | undefined;
      readonly standing: typeof HELD_STANDING.NEVER_FAILED;
      readonly retry: () => void;
    };

const NOT_FOUND: FoundTask = { taskId: undefined, standing: HELD_STANDING.LIVE };

const SEEKING: FoundTask = { taskId: undefined, standing: HELD_STANDING.NEVER };

/** A held task as a route's name finds it: its id, and the workspace its number counts in. */
export interface HeldTaskNamed {
  readonly id: string;
  readonly workspaceId: string;
}

/** No held task named: what a route naming none, or one the list doesn't hold, answers. */
const NONE_NAMED: readonly HeldTaskNamed[] = [];

/** The account signed in, whose finds are held under it; none while signed out, or for an account stored with no id. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** Says on the console a read asked again that did not go; the page still offers Try again. */
function retryLost(cause: unknown): void {
  console.error("Reading the task again did not go.", cause);
}

/**
 * Where a task the list holds no row of stands, by `own`, its own read's
 * standing (none for a number named with no workspace, which has no read of
 * its own), and `list`, the list's (`taskListStanding`): failed where its
 * own read failed, or the list's did with nothing kept, each with Try again
 * on what failed; answered once its own read has and the list is the
 * service's word this session, since only a live list says a task it does
 * not name is not there; sought until then.
 */
function unlistedFound(
  taskId: string,
  own: HeldStanding | undefined,
  list: HeldStanding,
  acts: ActPortClient,
): FoundTask {
  if (own === HELD_STANDING.NEVER_FAILED) {
    return {
      taskId,
      standing: HELD_STANDING.NEVER_FAILED,
      retry: () => {
        acts[ACT_KIND.TASKS_HELD_RETRY]({ taskId }).catch(retryLost);
      },
    };
  }

  const answered = own !== HELD_STANDING.NEVER;

  // Note that a list that failed with nothing kept offers Try again on itself even where the task's own read answered, since only a live list says a task it does not name is not there.
  if (list === HELD_STANDING.NEVER_FAILED) {
    return {
      taskId,
      standing: HELD_STANDING.NEVER_FAILED,
      retry: () => {
        acts[ACT_KIND.TASKS_REFRESH]().catch(retryLost);
      },
    };
  }

  const standing =
    answered && list === HELD_STANDING.LIVE ? HELD_STANDING.LIVE : HELD_STANDING.NEVER;

  return { taskId, standing };
}

/**
 * The held tasks `named` names, newest first: the one with that id, or each
 * with that number, a number counting within each workspace. Note that the
 * list is read by that key alone, so a caller is drawn again only as such a
 * task comes, goes, or moves workspace, never as any other of the account's
 * tasks moves, as a working agent's turn moves its task. Note too that a
 * task named by its id, as every row's open names it, is read by that key,
 * with no query over the account's tasks, since a task page's open read it
 * three times over in the commit its push waited on.
 */
export function useHeldTasksNamed(named: string | undefined): readonly HeldTaskNamed[] {
  const number =
    named === undefined ? undefined : taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: named });

  const byId = useTaskRow(number === undefined ? named : undefined);
  const byIdId = byId?.id;
  const byIdWorkspace = byId?.workspaceId;

  const heldById = useMemo(
    () =>
      byIdId === undefined || byIdWorkspace === undefined
        ? NONE_NAMED
        : [{ id: byIdId, workspaceId: byIdWorkspace }],
    [byIdId, byIdWorkspace],
  );

  const read = useTaskWindowRead(
    number === undefined ? undefined : { kind: TASK_WINDOW.NUMBERS, numbers: [number] },
  );

  // Note that only a settled read names a number's tasks, since one rebuilt for another number holds the last number's rows until it answers, and a route must never open one of those.
  const settled = read.status === WINDOW_READ.ROWS && read.settled ? read.rows : undefined;

  const data = useMemo(
    () =>
      settled === undefined
        ? NONE_NAMED
        : settled.map((task) => ({ id: task.id, workspaceId: task.workspaceId })),
    [settled],
  );

  return number === undefined ? heldById : data;
}

/**
 * The task `named` names, by its id or its number, with `workspace` the
 * workspace a link names a number in. Note that a number with no workspace
 * is handed on as it stands, for the held list to match, as a route that
 * names one that way always has been.
 */
export function useFoundTask(named: string | undefined, workspace: string | undefined): FoundTask {
  const acts = useHostActs();
  const held = useHeldTasksNamed(named);
  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const number =
    named === undefined ? undefined : taskNumberOf({ kind: LINK_DESTINATION.TASK, taskId: named });

  const home = workspace === undefined ? undefined : workspaceOfSlug(workspaces ?? [], workspace);

  const listed =
    number === undefined
      ? held[0]
      : held.find((task) => workspace === undefined || task.workspaceId === home?.id);

  const finds = number !== undefined && workspace !== undefined && listed === undefined;

  // Note that the find is held by the account too, so one account's answer never stands for another's after a switch; it never waits on the id, which an account may lack.
  const found = useQuery({
    queryKey: [TASK_BY_NUMBER_QUERY, accountId, workspace, number],
    queryFn: () =>
      acts[ACT_KIND.TASKS_FIND]({ workspace: workspace ?? "", number: number ?? 0 }).then(
        (answer) => {
          if (!("failure" in answer)) return answer.taskId;

          // Note that only the service's word that no task of the account's answers to the number says it is missing; a find that was never answered is no such word, and fails as the read it is.
          if (answer.failure === TASK_CALL_FAILURE.NOT_FOUND) return null;

          throw new Error(FIND_UNANSWERED);
        },
      ),
    enabled: finds,
    // Note that only a find never answered throws, so it alone is asked again; the service's word that none was found answers null, which is never retried.
    retry: FIND_RETRIES,
  });

  const taskId = listed?.id ?? (finds ? (found.data ?? undefined) : named);

  // Note that a task the list doesn't hold, named by its id or found by its number, opens from its own read, which is sought until it answers.
  const unlisted = listed === undefined && taskId !== undefined && (number === undefined || finds);

  const own = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        unlisted && taskId !== undefined ? state[LIVE_READ.HELD_TASK][taskId] : undefined,
      [unlisted, taskId],
    ),
  );

  const { data: list = HELD_STANDING.NEVER } = useQuery({
    ...appStateQuery,
    select: (state) => taskListStanding(state.tasks),
  });

  if (named === undefined) return NOT_FOUND;

  if (finds && found.isPending) return SEEKING;

  // Note that a find answered once keeps its answer where asking again fails.
  if (finds && found.isError && found.data === undefined) {
    return {
      taskId: undefined,
      standing: HELD_STANDING.NEVER_FAILED,
      retry: () => void found.refetch(),
    };
  }

  if (listed !== undefined) return { taskId, standing: HELD_STANDING.LIVE };

  // Note that the service's word that no task answers to the number is taken at once.
  if (taskId === undefined) return NOT_FOUND;

  return unlistedFound(taskId, unlisted ? own.standing : undefined, list, acts);
}
