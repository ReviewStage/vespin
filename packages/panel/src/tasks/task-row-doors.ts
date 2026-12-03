import { LIVE_READ } from "@repo/features/live-wire";
import { renamedTask, type TaskNames } from "@repo/features/tasks-model";
import type { ACT_KIND } from "@repo/host/acts";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { useTaskListCollections } from "../task-list-collections.js";
import type { ROW_WRITE, RowDoors, TaskRows } from "../undo-stack.js";
import { appStateIn, selectListedTasks } from "../use-app-state.js";

type TaskRowKind =
  | (typeof ROW_WRITE)["TASK_RENAME" | "TASK_PIN" | "AGENT_PIN" | "TASK_STANDING"]["kind"]
  | typeof ACT_KIND.TASKS_BLOCK
  | typeof ACT_KIND.TASKS_SET_PARENT;

const NO_NAMES_TYPED: TaskNames = new Map();

const NONE_TYPED = (): TaskNames => NO_NAMES_TYPED;

function taskRowsNow(
  collections: TaskListCollections,
  client: QueryClient,
  typedNames: TaskNames,
): TaskRows {
  const state = appStateIn(client);
  const listed = state === undefined ? undefined : selectListedTasks(state);

  return {
    listed: (taskId) => {
      const row = collections.tasks.get(taskId);

      return row === undefined ? undefined : renamedTask(row, typedNames);
    },
    agents: () => (listed?.listed === true ? collections.agents.toArray : undefined),
    agentPins: listed?.taskAgentPins ?? [],
    activeTaskId: listed?.activeTaskId,
    held: state?.[LIVE_READ.HELD_TASK],
  };
}

export function useTaskRowDoors<Kind extends TaskRowKind>(
  kind: Kind,
  typedNames: () => TaskNames = NONE_TYPED,
): RowDoors<TaskRows, Kind> {
  const client = useQueryClient();
  const collections = useTaskListCollections();
  const { mutateAsync: send } = useMutation(actMutation(kind));

  return { rows: () => taskRowsNow(collections, client, typedNames()), send };
}
