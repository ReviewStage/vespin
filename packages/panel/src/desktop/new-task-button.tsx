import type { TaskStanding } from "@repo/features/task-wire";
import { TASKS_GROUP, type TasksGroupHead } from "@repo/features/tasks-page-model";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { BUTTON_SIZE, ComposeIcon, IconButton, PlusIcon, Tooltip } from "@repo/ui";
import { memo } from "react";
import { useSteadyDoor } from "../steady-door.js";
import { type QuickAddInto, useNewTaskShown } from "../tasks/use-new-task.js";
import type { SidebarTasksControl } from "./sidebar-open.js";

/**
 * new-task-button.tsx -- New task as a glyph: the sidebar's at its workspace row's end, and the title bar's while the sidebar is folded, opening New task's dialog; and a group's +: a sidebar repository's, opening it on the repository, and a Tasks page group's, adding a task in the group in place (`quick-add.tsx`).
 */

/** What a Tasks page group's + names, to a reader, for the task it adds: one in a status, priority, or repository, or for a person. */
export function groupNewTaskWords(head: TasksGroupHead, words: string): string {
  if (head.kind !== TASKS_GROUP.ASSIGNEE) return `New task in ${words}`;

  return head.assigneeId === null ? "New unassigned task" : `New task for ${words}`;
}

/** What a task dropped on a group, or started from its +, is sent: the group's status or priority, its assignee, null for No assignee's, or its Manager, null for No Manager's; nothing for a group that stands for none of them. */
export function groupStanding(head: TasksGroupHead): TaskStanding | undefined {
  if (head.kind === TASKS_GROUP.STATUS) return { status: head.status };

  if (head.kind === TASKS_GROUP.PRIORITY) return { priority: head.priority };

  if (head.kind === TASKS_GROUP.ASSIGNEE) return { assigneeId: head.assigneeId };

  // Note that a Manager archived since still heads its tasks but takes no more, since the service refuses it.
  if (head.kind === TASKS_GROUP.MANAGER) {
    return head.offered ? { managerAgentId: head.managerAgentId } : undefined;
  }

  return undefined;
}

/**
 * New task's glyph: at the end of the sidebar's workspace row, and beside
 * the toggle while the sidebar is folded. A press asks for the New task
 * dialog over whatever stands, or Home's own composer on Home, the way a
 * chat app keeps its compose button in reach; `onNewTask` asks for it where
 * a press must first leave a place, else the tasks' own door is pressed.
 * It is the place shown while New task's words are in sight: its card open,
 * or, where told, Home's composer. Pressed by nothing while no one is
 * signed in. Note that it reads whether the card stands itself
 * (`useNewTaskShown`), so the card opening draws it alone.
 */
export function NewTaskButton({
  tasks,
  home = false,
  onNewTask = tasks.newTask.onOpen,
}: {
  tasks: SidebarTasksControl;
  /** Whether Home's composer is in sight, New task's words standing there. */
  home?: boolean;
  onNewTask?: () => void;
}): React.JSX.Element {
  const current = useNewTaskShown().open || home;

  return (
    <Tooltip label="New task" command={APP_COMMAND.NEW_TASK}>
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

/** A group's + as drawn, held while its name holds (`NewTaskInButton`). */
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

/**
 * A group's +, at its head's end, named for the task it starts. Note that
 * its press is a steady door calling the newest, because its header makes
 * one afresh on each draw of the list, which would draw the + and its hint
 * again for nothing they show.
 */
export function NewTaskInButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}): React.JSX.Element {
  return <DrawnNewTaskInButton label={label} onPress={useSteadyDoor(onPress)} />;
}

/** Where a Tasks page group's quick add puts its task: the group's status, priority, or assignee, or its repository; nothing for a group a task cannot be added to, pinned tasks, a section, a creator, a Manager, whom a member asks for work rather than adding it here, or tasks with no repository. */
export function quickAddInto(head: TasksGroupHead): QuickAddInto | undefined {
  if (head.kind === TASKS_GROUP.REPOSITORY) {
    return head.repository === null ? undefined : { repository: head.repository };
  }

  if (head.kind === TASKS_GROUP.MANAGER) return undefined;

  const standing = groupStanding(head);

  return standing === undefined ? undefined : { standing };
}
