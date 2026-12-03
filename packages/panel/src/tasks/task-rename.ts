import type { TaskNames } from "@repo/features/tasks-model";
import { mutationOptions, useQuery } from "@tanstack/react-query";
import { sendAct } from "../act.js";
import type { RenameTerms } from "../rename-write.js";
import { pressRows, ROW_WRITE, type RowDoors, type TaskRows } from "../undo-stack.js";
import { appStateQuery, selectFixtureStaged } from "../use-app-state.js";
import { useTaskRowDoors } from "./task-row-doors.js";

const TASK_RENAMED_NOTE = "Task renamed";

interface TaskRenameAsk {
  readonly taskId: string;
  readonly name: string;
}

export const TASK_RENAME_TERMS: RenameTerms<boolean, TaskRenameAsk> = {
  ask: (taskId, name) => ({ taskId, name }),
  asked: ({ taskId, name }) => ({ subjectId: taskId, name }),
  refused: (renamed) => !renamed,
};

function taskRenameMutation(
  send: (asked: TaskRenameAsk) => Promise<boolean>,
  doors: RowDoors<TaskRows, typeof ROW_WRITE.TASK_RENAME.kind> | undefined,
) {
  return mutationOptions({
    mutationKey: [ROW_WRITE.TASK_RENAME.kind],
    mutationFn: send,
    onMutate: (asked) =>
      doors === undefined
        ? undefined
        : pressRows(ROW_WRITE.TASK_RENAME, doors, [
            { id: asked.taskId, after: { name: asked.name } },
          ]),
    onSuccess: (renamed, _asked, pressed) => {
      if (renamed) pressed?.keep(TASK_RENAMED_NOTE);
    },
  });
}

export function useTaskRename(typedNames: () => TaskNames) {
  const fixture = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const doors = useTaskRowDoors(ROW_WRITE.TASK_RENAME.kind, typedNames);

  return fixture
    ? taskRenameMutation(() => Promise.resolve(false), undefined)
    : taskRenameMutation((asked) => sendAct(ROW_WRITE.TASK_RENAME.kind, asked), doors);
}
