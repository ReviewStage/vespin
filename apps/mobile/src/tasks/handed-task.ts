import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { handedValue } from "../handed-value.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskRow } from "./task-windows.js";
import { taskListedOnce } from "./use-tasks.js";

const handedTask = handedValue<TaskSummary>();

export const useHandedTaskSignOut = handedTask.useSignOut;
export const useHandTask = handedTask.useHand;

export function useHandedTask(taskId: string | undefined): TaskSummary | undefined {
  const row = useTaskRow(taskId);

  const { data: ownRead } = useQuery({
    ...appStateQuery,
    select: (state: AppStateSnapshot) =>
      taskId === undefined ? undefined : state[LIVE_READ.HELD_TASK][taskId]?.rows,
  });

  const [listed, setListed] = useState(
    () => (taskId !== undefined && taskListedOnce(taskId)) || row !== undefined,
  );

  if (!listed && row !== undefined) setListed(true);

  const ownTask = !listed && ownRead !== undefined && "task" in ownRead ? ownRead.task : undefined;
  const taken = handedTask.useTake(taskId);

  const [retired, setRetired] = useState(() => row !== undefined || ownTask !== undefined);

  if (!retired && (row !== undefined || ownTask !== undefined)) setRetired(true);

  const gone = ownRead !== undefined && "gone" in ownRead;

  return row ?? ownTask ?? (retired || gone ? undefined : taken);
}
