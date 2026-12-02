
import { signedInAccountId } from "@repo/credentials/snapshot";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskListLive } from "./task-live.js";
import { useTaskRowRead } from "./task-windows.js";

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
  const read = useTaskRowRead(taskId);
  const listLive = useTaskListLive();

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

  // Note that only a list the service answered this session says the task is gone; a kept list without it is an earlier session's, which may predate the task.
  return read.row ?? (read.answered && listLive ? undefined : taken?.task);
}
