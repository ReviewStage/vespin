import type { TaskSummary } from "@repo/features/task-wire";
import {
  filterValues,
  TASKS_FILTER_FIELD,
  type TasksDisplay,
  type TasksFilter,
  type TasksGroup,
} from "@repo/features/tasks-page-model";
import { readAlike } from "@repo/features/turn-rows";
import { useLayoutEffect, useMemo, useRef } from "react";
import { useHeldOrder } from "../tasks/use-held-order.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { selectPendingTasks, useAppStateSlice } from "../use-app-state.js";

const LAID_OUT_DEPTH = 2;

interface HeldTasksView {
  readonly workspaceId: string | undefined;
  readonly filter: TasksFilter;
  readonly display: TasksDisplay;
}

function sameFilter(a: TasksFilter, b: TasksFilter): boolean {
  return Object.values(TASKS_FILTER_FIELD).every((field) => {
    const was = filterValues(a, field);
    const now = filterValues(b, field);

    return was.length === now.length && was.every((value, at) => value === now[at]);
  });
}

function sameTasksOrder(was: HeldTasksView, now: HeldTasksView): boolean {
  return (
    was.workspaceId === now.workspaceId &&
    was.display.grouping === now.display.grouping &&
    was.display.order === now.display.order &&
    was.display.completed === now.display.completed &&
    was.display.pinnedFirst === now.display.pinnedFirst &&
    was.display.subTasks === now.display.subTasks &&
    sameFilter(was.filter, now.filter)
  );
}

export function useHeldTasks(
  tasks: Pick<TasksControl, "shown">,
  listed: readonly TaskSummary[],
  view: HeldTasksView,
  group: (tasks: readonly TaskSummary[]) => readonly TasksGroup[],
  groupInputs: readonly unknown[],
): readonly TasksGroup[] {
  const live = new Map(listed.map((task) => [task.id, task] as const));
  const pendingIds = useAppStateSlice(selectPendingTasks);
  const pending = useMemo(() => new Set<string>(pendingIds), [pendingIds]);
  const waited = useRef<ReadonlySet<string>>(pending);

  const moving = (task: TaskSummary) => pending.has(task.id) || waited.current.has(task.id);

  const placed = (held: ReadonlyMap<string, TaskSummary>) =>
    listed.map((task) => (moving(task) ? task : (held.get(task.id) ?? task)));

  const groups = useHeldOrder<HeldTasksView, TaskSummary, readonly TasksGroup[]>(
    view,
    tasks.shown,
    {
      sameOrder: sameTasksOrder,
      inputs: [listed, pending, waited.current, ...groupInputs],
      draw: (places) =>
        group(placed(places)).map((each) => ({
          ...each,
          tasks: each.tasks.map((task) => live.get(task.id) ?? task),
        })),
      placesOf: (drawn, held) => {
        const shown = new Set(drawn.flatMap((each) => each.tasks.map((task) => task.id)));

        return new Map(
          placed(held).flatMap((task) => (shown.has(task.id) ? [[task.id, task] as const] : [])),
        );
      },
    },
  );

  const laidOut = useRef(groups);
  const steady = readAlike(laidOut.current, groups, LAID_OUT_DEPTH) ? laidOut.current : groups;
  useLayoutEffect(() => {
    waited.current = pending;
    laidOut.current = steady;
  });

  return steady;
}
