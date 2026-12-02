
import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskRow } from "./task-windows.js";

const HAND_LIFE_MILLIS = 3000;

const OWN_READ = {
  HOLDS: "holds",
  GONE: "gone",
} as const;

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

  // Note that the task's own read answers whether it holds the task or says it is gone, either of which ends the hand.
  const { data: ownRead } = useQuery({
    ...appStateQuery,
    select: (state: AppStateSnapshot) => {
      const held = taskId === undefined ? undefined : state[LIVE_READ.HELD_TASK][taskId]?.rows;

      if (held === undefined) return undefined;

      return "gone" in held ? OWN_READ.GONE : OWN_READ.HOLDS;
    },
  });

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

  if (!retired && (row !== undefined || ownRead === OWN_READ.HOLDS)) setRetired(true);

  return row ?? (retired || ownRead === OWN_READ.GONE ? undefined : taken?.task);
}
