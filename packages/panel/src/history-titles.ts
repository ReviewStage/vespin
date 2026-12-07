import { MANAGER_VIEW_WORDS } from "@repo/features/manager-overview-model";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { agentOfTab } from "@repo/ui/tab-strip-model";
import type { HistoryRows } from "./places/history-rows.js";
import type { RoutedPlace } from "./places/routed-places.js";
import type { ManagerStep } from "./places/task-step.js";
import type { StepTitle } from "./places/window-steps.js";
import { agentName } from "./tasks/agent-model.js";
import {
  stripTabTitle,
  type TabNames,
  UNREAD_TAB_NAMES,
  untitledStripTab,
} from "./tasks/strip-tab-kinds.js";
import { isOverviewTab, type MainTab } from "./tasks/use-main-tabs.js";
import type { SidePanelTab } from "./tasks/use-side-panel.js";
import type { TasksControl } from "./tasks/use-tasks-tab.js";
import type { RoutedViews } from "./workspace-routes.js";

export const VERSION_HISTORY_WORDS = "Version history";

export const INBOX_WORDS = "Inbox";

export const SETTINGS_WORDS = "Settings";

export const ADMIN_WORDS = "Admin";

export const AUTOMATIONS_WORDS = "Automations";

export const AUTOMATION_RUNS_WORDS = "Runs";

export const NEW_AUTOMATION_WORDS = "New automation";

export const HOME_WORDS = "Home";

const DESCRIPTION_WORDS = "Description";

const THREADS_WORDS = "Threads";

const THREAD_WORDS = "Thread";

type StepNameTasks = Pick<TasksControl, "typedNames" | "activeTaskId" | "agents" | "pages"> & {
  readonly rows: HistoryRows;
  readonly itemTitle?: ((itemId: string) => string | undefined) | undefined;
  readonly threadTitle?: ((agentId: string, root: string) => string | undefined) | undefined;
};

function agentNameNow(tasks: StepNameTasks, taskId: string, agentId: string): string | undefined {
  const open = taskId === tasks.activeTaskId ? tasks.agents.rowNow(agentId) : undefined;

  const listed = tasks.rows.agent(agentId);
  const line = open ?? (listed?.taskId === taskId ? listed : undefined);

  return line === undefined ? undefined : agentName(line, tasks.agents.models);
}

function stepNames(tasks: StepNameTasks, taskId: string): TabNames {
  return {
    ...UNREAD_TAB_NAMES,
    agent: (agentId) => agentNameNow(tasks, taskId, agentId),
    subagent: () => "Worker",
    page: (tab) =>
      taskId === tasks.activeTaskId
        ? tasks.pages?.find((page) => page.id === tab.page)?.title
        : undefined,
  };
}

function columnTabLabel(tab: MainTab, taskId: string, tasks: StepNameTasks): string | undefined {
  return isOverviewTab(tab) ? DESCRIPTION_WORDS : stripTabTitle(tab, stepNames(tasks, taskId));
}

function withThreads(column: string, threads: boolean): string {
  return threads ? `${column} · ${THREADS_WORDS}` : column;
}

function sideTabLabel(tab: SidePanelTab, taskId: string, tasks: StepNameTasks): string | undefined {
  return stripTabTitle(tab, stepNames(tasks, taskId));
}

function shownSideTabLabel(tab: SidePanelTab, taskId: string, tasks: StepNameTasks): string {
  return sideTabLabel(tab, taskId, tasks) ?? untitledStripTab(tab);
}

type TitleTasksControl = Pick<
  TasksControl,
  | "typedNames"
  | "boundFor"
  | "activeTaskId"
  | "agents"
  | "pages"
  | "mainTabs"
  | "sidePanel"
  | "workspace"
  | "agentView"
  | "history"
  | "agentThreads"
>;

export type StepTitleTasks = TitleTasksControl & { readonly rows: HistoryRows };

export function taskName(tasks: StepNameTasks, taskId: string | undefined): string | undefined {
  if (taskId === undefined) return undefined;
  const listed = tasks.rows.task(taskId);

  return listed === undefined ? undefined : (tasks.typedNames.get(taskId) ?? listed.name);
}

export function stepTitle(
  routed: RoutedPlace | undefined,
  control: TitleTasksControl,
  rows: HistoryRows,
  views: RoutedViews,
): StepTitle | undefined {
  const tasks: StepTitleTasks = { ...control, rows };
  const under = () => stateStepTitle(tasks);

  return routed === undefined ? under() : routed.title(tasks, under, views);
}

function stateStepTitle(tasks: StepTitleTasks): StepTitle | undefined {
  if (tasks.boundFor === undefined) return { label: HOME_WORDS };
  const name = taskName(tasks, tasks.boundFor);

  if (name === undefined) return undefined;

  if (tasks.activeTaskId !== tasks.boundFor) return { label: name };
  const { boundFor } = tasks;
  const columnTab = tasks.mainTabs.tab;
  const columnAgent = agentOfTab(columnTab);
  const label = columnTab === undefined ? undefined : columnTabLabel(columnTab, boundFor, tasks);

  const threads =
    columnAgent !== undefined && tasks.agentThreads.shown(boundFor, columnAgent) !== undefined;

  const column = label === undefined ? undefined : withThreads(label, threads);

  const side =
    tasks.sidePanel.open && tasks.sidePanel.tab !== undefined
      ? shownSideTabLabel(tasks.sidePanel.tab, boundFor, tasks)
      : undefined;

  const shown = [column, side].filter((part) => part !== undefined);

  if (shown.length === 0) return { label: name, detail: undefined };

  return { label: name, detail: shown.join(" · "), panes: { column, side } };
}

export const NAMED_STEP = {
  TASK: "task",
  VERSION_HISTORY: "version-history",
  INBOX: "inbox",
  PERSON: "person",
  MANAGER: "manager",
} as const;

export type NamedStep =
  | {
      readonly kind: typeof NAMED_STEP.TASK;
      readonly taskId: string;
      readonly column: MainTab | undefined;
      readonly side: SidePanelTab | undefined;
      readonly threads: boolean;
    }
  | { readonly kind: typeof NAMED_STEP.VERSION_HISTORY; readonly taskId: string }
  | {
      readonly kind: typeof NAMED_STEP.INBOX;
      readonly taskId: string | undefined;
      readonly itemId: string | undefined;
    }
  | { readonly kind: typeof NAMED_STEP.PERSON; readonly userId: string }
  | {
      readonly kind: typeof NAMED_STEP.MANAGER;
      readonly agentId: string;
      readonly step: ManagerStep;
    };

function memberName(
  members: readonly WorkspaceMember[] | undefined,
  userId: string,
): string | undefined {
  return members?.find((member) => member.userId === userId)?.name;
}

function liveTaskTitle(
  step: Extract<NamedStep, { kind: typeof NAMED_STEP.TASK }>,
  kept: StepTitle | undefined,
  tasks: StepNameTasks,
): StepTitle | undefined {
  const label = taskName(tasks, step.taskId) ?? kept?.label;

  if (label === undefined) return undefined;
  const { taskId, column, side, threads } = step;
  const named = column === undefined ? undefined : columnTabLabel(column, taskId, tasks);

  const columnName =
    column === undefined
      ? null
      : named === undefined
        ? kept?.panes?.column
        : withThreads(named, threads);

  const sideName =
    side === undefined ? null : (sideTabLabel(side, taskId, tasks) ?? kept?.panes?.side);

  if (columnName === undefined || sideName === undefined) return { label, detail: kept?.detail };
  const shown = [columnName, sideName].filter((part) => part !== null);

  return { label, detail: shown.length === 0 ? undefined : shown.join(" · ") };
}

function managerStepDetail(agentId: string, step: ManagerStep, tasks: StepNameTasks): string {
  const root = step.threads?.itemId;

  if (root === undefined) return MANAGER_VIEW_WORDS[step.view];
  const said = tasks.threadTitle?.(agentId, root);

  return said === undefined || said.length === 0 ? THREAD_WORDS : `${THREAD_WORDS} · ${said}`;
}

function liveManagerTitle(
  step: Extract<NamedStep, { kind: typeof NAMED_STEP.MANAGER }>,
  kept: StepTitle | undefined,
  tasks: StepNameTasks,
): StepTitle | undefined {
  const listed = tasks.rows.agent(step.agentId);
  const label = listed === undefined ? kept?.label : agentName(listed, tasks.agents.models);

  return label === undefined
    ? undefined
    : { label, detail: managerStepDetail(step.agentId, step.step, tasks) };
}

export function liveStepTitle(
  step: NamedStep | undefined,
  kept: StepTitle | undefined,
  tasks: StepNameTasks,
  members: readonly WorkspaceMember[] | undefined,
): StepTitle | undefined {
  switch (step?.kind) {
    case undefined:
      return kept;
    case NAMED_STEP.TASK:
      return liveTaskTitle(step, kept, tasks);
    case NAMED_STEP.VERSION_HISTORY: {
      const label = taskName(tasks, step.taskId) ?? kept?.label;

      return label === undefined ? undefined : { label, detail: VERSION_HISTORY_WORDS };
    }

    case NAMED_STEP.INBOX: {
      const task = kept?.detail === undefined ? undefined : taskName(tasks, step.taskId);
      const thread = step.itemId === undefined ? undefined : tasks.itemTitle?.(step.itemId);
      const shown = [thread, task ?? kept?.detail].filter((part) => part !== undefined);

      return {
        label: kept?.label ?? INBOX_WORDS,
        detail: shown.length === 0 ? undefined : shown.join(" · "),
      };
    }

    case NAMED_STEP.MANAGER:
      return liveManagerTitle(step, kept, tasks);
    case NAMED_STEP.PERSON: {
      const label = memberName(members, step.userId) ?? kept?.label;

      return label === undefined ? undefined : { label, detail: kept?.detail };
    }
  }
}
