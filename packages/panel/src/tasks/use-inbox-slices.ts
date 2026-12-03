import type { AccountFailedRun } from "@repo/features/account-inbox-wire";
import type { AppInboxTask, AppInboxTaskHolding } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { type TaskListRows, useTaskListRows } from "../task-list-collections.js";
import {
  appStateQuery,
  selectFailedRuns,
  selectInboxTasks,
  selectInboxWaiting,
} from "../use-app-state.js";
import type { TasksControl } from "./use-tasks-tab.js";

const NOTHING_WAITING: readonly AppInboxTask[] = [];

const NO_TASKS_HOLDING: readonly AppInboxTaskHolding[] = [];

const NO_FAILED_RUNS: readonly AccountFailedRun[] = [];

function inWorkspace<Entry extends { readonly taskId: string }>(
  entries: readonly Entry[],
  rows: Pick<TaskListRows, "task">,
  workspaceId: string | undefined,
): readonly Entry[] {
  if (workspaceId === undefined) return entries;

  return entries.filter((entry) => rows.task(entry.taskId)?.workspaceId === workspaceId);
}

export function useInboxWaitingTasks(): readonly AppInboxTask[] {
  return useQuery({ ...appStateQuery, select: selectInboxWaiting }).data ?? NOTHING_WAITING;
}

export function useInboxTaskHoldings(): readonly AppInboxTaskHolding[] {
  return useQuery({ ...appStateQuery, select: selectInboxTasks }).data ?? NO_TASKS_HOLDING;
}

export function useListedInbox(control: Pick<TasksControl, "workspace">): {
  readonly inbox: readonly AppInboxTask[];
  readonly inboxTasks: readonly AppInboxTaskHolding[];
} {
  const waiting = useInboxWaitingTasks();
  const holdings = useInboxTaskHoldings();
  const rows = useTaskListRows();
  const workspaceId = control.workspace?.id;

  return useMemo(
    () => ({
      inbox: inWorkspace(waiting, rows, workspaceId),
      inboxTasks: inWorkspace(holdings, rows, workspaceId),
    }),
    [waiting, holdings, rows, workspaceId],
  );
}

export function useFailedRuns(): readonly AccountFailedRun[] {
  return useQuery({ ...appStateQuery, select: selectFailedRuns }).data ?? NO_FAILED_RUNS;
}
