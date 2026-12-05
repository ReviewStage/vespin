import { signedInAccountId } from "@repo/credentials/snapshot";
import { LINK_DESTINATION, taskNumberOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import type { ActPortClient } from "@repo/host/contract";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { WINDOW_READ } from "@repo/host/read-window";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { useTaskListStanding } from "./task-live.js";
import { useTaskRow, useTaskWindowRead } from "./task-windows.js";

const TASK_BY_NUMBER_QUERY = "task-by-number";

const FIND_RETRIES = 2;

const FIND_UNANSWERED = "The task's number was not answered.";

export type FoundTask =
  | {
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

export interface HeldTaskNamed {
  readonly id: string;
  readonly workspaceId: string;
}

const NONE_NAMED: readonly HeldTaskNamed[] = [];

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

function retryLost(cause: unknown): void {
  console.error("Reading the task again did not go.", cause);
}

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

interface TasksNamed {
  readonly held: readonly HeldTaskNamed[];
  readonly known: boolean;
}

function useTasksNamed(named: string | undefined): TasksNamed {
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

  const rows = read.status === WINDOW_READ.ROWS ? read.rows : undefined;

  const known =
    number === undefined ||
    read.status === WINDOW_READ.FAILED ||
    (read.status === WINDOW_READ.ROWS && read.settled);

  const byNumber = useMemo(
    () =>
      rows === undefined
        ? NONE_NAMED
        : rows
            .filter((task) => task.number === number)
            .map((task) => ({ id: task.id, workspaceId: task.workspaceId })),
    [rows, number],
  );

  const held = number === undefined ? heldById : byNumber;

  return useMemo(() => ({ held, known }), [held, known]);
}

export function useHeldTasksNamed(named: string | undefined): readonly HeldTaskNamed[] {
  return useTasksNamed(named).held;
}

export function useFoundTask(named: string | undefined, workspace: string | undefined): FoundTask {
  const acts = useHostActs();
  const { held, known } = useTasksNamed(named);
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

  const found = useQuery({
    queryKey: [TASK_BY_NUMBER_QUERY, accountId, workspace, number],
    queryFn: () =>
      acts[ACT_KIND.TASKS_FIND]({ workspace: workspace ?? "", number: number ?? 0 }).then(
        (answer) => {
          if (!("failure" in answer)) return answer.taskId;

          if (answer.failure === TASK_CALL_FAILURE.NOT_FOUND) return null;

          throw new Error(FIND_UNANSWERED);
        },
      ),
    enabled: finds && known,
    retry: FIND_RETRIES,
  });

  const taskId = listed?.id ?? (finds ? (found.data ?? undefined) : named);

  const unlisted = listed === undefined && taskId !== undefined && (number === undefined || finds);

  const own = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        unlisted && taskId !== undefined ? state[LIVE_READ.HELD_TASK][taskId] : undefined,
      [unlisted, taskId],
    ),
  );

  const list = useTaskListStanding();

  if (named === undefined) return NOT_FOUND;

  if (finds && found.isPending) return SEEKING;

  if (finds && found.isError && found.data === undefined) {
    return {
      taskId: undefined,
      standing: HELD_STANDING.NEVER_FAILED,
      retry: () => void found.refetch(),
    };
  }

  if (listed !== undefined) return { taskId, standing: HELD_STANDING.LIVE };

  if (taskId === undefined) return NOT_FOUND;

  return unlistedFound(taskId, unlisted ? own.standing : undefined, list, acts);
}
