import { LIVE_READ } from "@repo/features/live-wire";
import {
  isTaskSettled,
  type Task,
  type TaskPriority,
  type TaskStanding,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHeldTasks, AppStateSnapshot } from "@repo/host/app-state";
import type { PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import { APP_SETTING_SCHEMA, isTheme, type Theme } from "@repo/settings";
import type { AppSettings } from "@repo/settings/wire";
import { ACTION_RESULT_STATUS } from "@repo/wire";

interface TaskChoice {
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
}

export interface DemoChoices {
  readonly theme?: Theme;
  readonly tasks: ReadonlyMap<string, TaskChoice>;
}

export const NO_DEMO_CHOICES: DemoChoices = { tasks: new Map() };

interface ChosenBy {
  readonly choices: DemoChoices;
  readonly answer: PortActResult<PortActKind>;
}

export function demoKeeps({ assigneeId, managerAgentId }: TaskStanding): boolean {
  return assigneeId === undefined && managerAgentId === undefined;
}

function themeChosen(
  payload: PortActPayload<typeof ACT_KIND.SETTING_UPDATE>,
  choices: DemoChoices,
  settings: AppSettings | undefined,
): ChosenBy | undefined {
  const { field, value } = payload;

  if (field !== APP_SETTING_SCHEMA.theme.field || !isTheme(value) || settings === undefined) {
    return undefined;
  }

  return {
    choices: { ...choices, theme: value },
    answer: {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      settings: { ...settings, stored: { ...settings.stored, theme: value } },
    },
  };
}

function standingChosen(
  payload: PortActPayload<typeof ACT_KIND.TASKS_SET_STANDING>,
  choices: DemoChoices,
): ChosenBy | undefined {
  const { taskId, status, priority } = payload;

  if (!demoKeeps(payload) || (status === undefined && priority === undefined)) return undefined;

  const choice: TaskChoice = {
    ...choices.tasks.get(taskId),
    ...(status === undefined ? undefined : { status }),
    ...(priority === undefined ? undefined : { priority }),
  };

  return {
    choices: { ...choices, tasks: new Map(choices.tasks).set(taskId, choice) },
    answer: true,
  };
}

export function demoChoiceOf(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
  choices: DemoChoices,
  settings: AppSettings | undefined,
): ChosenBy | undefined {
  if (kind === ACT_KIND.SETTING_UPDATE) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is a setting's.
    return themeChosen(payload as PortActPayload<typeof kind>, choices, settings);
  }

  if (kind !== ACT_KIND.TASKS_SET_STANDING) return undefined;

  // SAFETY: as above, the kind is a task standing's.
  return standingChosen(payload as PortActPayload<typeof kind>, choices);
}

function chosenTask<Row extends TaskSummary>(task: Row, choice: TaskChoice | undefined): Row {
  if (choice === undefined) return task;
  const { status, priority } = choice;
  const prioritized = priority === undefined ? task : { ...task, priority };

  if (status === undefined) return prioritized;

  if (isTaskSettled(status)) return { ...prioritized, status };
  const { completedAt: _done, ...open } = prioritized;

  // SAFETY: the task less its completion time is the task reopened, every other field as it was.
  return { ...open, status } as Row;
}

export function chosenDemoTasks<View extends TaskListParts>(
  view: View,
  choices: DemoChoices,
): View {
  if (choices.tasks.size === 0) return view;

  return { ...view, tasks: view.tasks.map((task) => chosenTask(task, choices.tasks.get(task.id))) };
}

function chosenHeldTasks(held: AppHeldTasks, choices: DemoChoices): AppHeldTasks {
  if (choices.tasks.size === 0) return held;

  return Object.fromEntries(
    Object.entries(held).map(([taskId, read]) => {
      const rows = read.rows;

      if (rows === undefined || !("task" in rows)) return [taskId, read];

      const task: Task = chosenTask(rows.task, choices.tasks.get(taskId));

      return [taskId, task === rows.task ? read : { ...read, rows: { task } }];
    }),
  );
}

export function chosenDemoAppState(
  state: AppStateSnapshot,
  choices: DemoChoices,
): AppStateSnapshot {
  const { theme } = choices;
  const { settings } = state;

  const themed =
    theme === undefined || settings === undefined
      ? undefined
      : { settings: { ...settings, stored: { ...settings.stored, theme } } };

  if (themed === undefined && choices.tasks.size === 0) return state;

  return {
    ...state,
    ...themed,
    [LIVE_READ.HELD_TASK]: chosenHeldTasks(state[LIVE_READ.HELD_TASK], choices),
  };
}
