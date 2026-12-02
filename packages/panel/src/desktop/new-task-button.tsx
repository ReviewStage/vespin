import type { TaskStanding } from "@repo/features/task-wire";
import { TASKS_GROUP, type TasksGroupHead } from "@repo/features/tasks-page-model";
import { BUTTON_SIZE, ComposeIcon, IconButton, PlusIcon, Tooltip } from "@repo/ui";
import { memo } from "react";
import { useSteadyDoor } from "../steady-door.js";
import { type QuickAddInto, useNewTaskShown } from "../tasks/use-new-task.js";
import type { SidebarTasksControl } from "./sidebar-open.js";

export function groupNewTaskWords(head: TasksGroupHead, words: string): string {
  if (head.kind !== TASKS_GROUP.ASSIGNEE) return `New task in ${words}`;

  return head.assigneeId === null ? "New unassigned task" : `New task for ${words}`;
}

export function groupStanding(head: TasksGroupHead): TaskStanding | undefined {
  if (head.kind === TASKS_GROUP.STATUS) return { status: head.status };

  if (head.kind === TASKS_GROUP.PRIORITY) return { priority: head.priority };

  if (head.kind === TASKS_GROUP.ASSIGNEE) return { assigneeId: head.assigneeId };

  if (head.kind === TASKS_GROUP.MANAGER) {
    return head.offered ? { managerAgentId: head.managerAgentId } : undefined;
  }

  return undefined;
}

export function NewTaskButton({
  tasks,
  onNewTask = tasks.newTask.onOpen,
}: {
  tasks: SidebarTasksControl;
  onNewTask?: () => void;
}): React.JSX.Element {
  const current = useNewTaskShown().open;

  return (
    <Tooltip label="New task">
      <IconButton
        icon={<ComposeIcon />}
        label="New task"
        aria-current={current ? "page" : undefined}
        disabled={!tasks.signedIn}
        onClick={onNewTask}
      />
    </Tooltip>
  );
}

const DrawnNewTaskInButton = memo(function DrawnNewTaskInButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <IconButton icon={<PlusIcon />} label={label} size={BUTTON_SIZE.COMPACT} onClick={onPress} />
    </Tooltip>
  );
});

export function NewTaskInButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}): React.JSX.Element {
  return <DrawnNewTaskInButton label={label} onPress={useSteadyDoor(onPress)} />;
}

export function quickAddInto(head: TasksGroupHead): QuickAddInto | undefined {
  if (head.kind === TASKS_GROUP.REPOSITORY) {
    return head.repository === null ? undefined : { repository: head.repository };
  }

  if (head.kind === TASKS_GROUP.MANAGER) return undefined;

  const standing = groupStanding(head);

  return standing === undefined ? undefined : { standing };
}
