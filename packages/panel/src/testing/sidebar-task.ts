import type { TaskSummary } from "@repo/features/task-wire";
import { createElement, type ReactElement } from "react";
import { type OpenMarks, SidebarOpenProvider } from "../desktop/sidebar-open.js";
import { SidebarTask } from "../desktop/task-actions.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";

interface SidebarTaskDrawn {
  readonly current?: boolean;
  readonly now: number;
  readonly onOpen: () => void;
  readonly key?: string;
}

export function sidebarTaskRow(
  tasks: TasksControl,
  task: TaskSummary,
  { current = false, now, onOpen, key }: SidebarTaskDrawn,
): ReactElement {
  const marks: OpenMarks = { current: () => current, marked: () => current, unread: () => false };

  return createElement(SidebarOpenProvider, {
    key,
    tasks,
    watched: undefined,
    children: createElement(SidebarTask, { tasks, task, marks, now, onOpen }),
  });
}
