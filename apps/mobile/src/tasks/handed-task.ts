
import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskRow } from "./task-windows.js";
import { taskListedOnce } from "./use-tasks.js";

const HAND_LIFE_MILLIS = 3000;

interface Handed {
  readonly accountId: string;
  readonly task: TaskSummary;
  readonly at: number;
}

let handed: Handed | undefined;

function handedLately(at: number): boolean {
  const age = Date.now() - at;

  return age >= 0 && age <= HAND_LIFE_MILLIS;
}

export function useHandedTaskSignOut(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) handed = undefined;
  }, [signedIn]);
}

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export function useHandTask(): (task: TaskSummary) => void {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useCallback(
    (task) => {
      handed = accountId === undefined ? undefined : { accountId, task, at: Date.now() };
    },
    [accountId],
  );
}

export function useHandedTask(taskId: string | undefined): TaskSummary | undefined {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const row = useTaskRow(taskId);

  // Note that the task's own read answers the task, which stands in the hand's place as a link-opened task's page draws it, or that it is gone; either ends the hand.
  const { data: ownRead } = useQuery({
    ...appStateQuery,
    select: (state: AppStateSnapshot) =>
      taskId === undefined ? undefined : state[LIVE_READ.HELD_TASK][taskId]?.rows,
  });

  // Whether the list held the task this session, on the page or in this sheet, kept in state set while rendering: a task it held and then dropped was deleted or moved out of reach, so its own read, which the host keeps after a delete, never stands in for it.
  const [listed, setListed] = useState(() => taskId !== undefined && taskListedOnce(taskId));

  if (!listed && row !== undefined) setListed(true);

  const ownTask = !listed && ownRead !== undefined && "task" in ownRead ? ownRead.task : undefined;

  const [taken] = useState(() =>
    taskId !== undefined &&
    handed !== undefined &&
    handed.accountId === accountId &&
    handed.task.id === taskId &&
    handedLately(handed.at)
      ? handed
      : undefined,
  );

  useEffect(() => {
    if (taken !== undefined && handed === taken) handed = undefined;
  }, [taken]);

  // Whether a row of the sheet's own took over from the hand, kept in state set while rendering, so a row later dropped, as a deleted task's is, never brings the hand back.
  const [retired, setRetired] = useState(false);

  if (!retired && (row !== undefined || ownTask !== undefined)) setRetired(true);

  const gone = ownRead !== undefined && "gone" in ownRead;

  return row ?? ownTask ?? (retired || gone ? undefined : taken?.task);
}
