import type { TaskSummary } from "@repo/features/task-wire";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { strandedHome, useMoveTaskDialog } from "./move-task-dialog.js";
import { TaskBanner } from "./task-banner.js";
import { WorkspaceCard, WorkspaceRef } from "./workspace-ref.js";

interface StrandedTaskNotice {
  readonly banner: React.JSX.Element | null;
  readonly dialog: React.JSX.Element | null;
}

export function useStrandedTaskBanner(
  tasks: Pick<TasksControl, "shown" | "me" | "workspaces" | "moveTask">,
  task: TaskSummary | undefined,
): StrandedTaskNotice {
  const moving = useMoveTaskDialog(tasks, task);
  const home = task === undefined ? undefined : strandedHome(tasks, task);
  const { ask } = moving;

  if (home === undefined || ask === undefined) return { banner: null, dialog: moving.dialog };
  const personal = tasks.workspaces[0]?.id === home.id;

  const moveWords = (
    <>
      Move to <ReplayPrivate>{home.name}</ReplayPrivate>
    </>
  );

  return {
    banner: (
      <TaskBanner action={{ label: moveWords, onPress: ask }}>
        This task's repository belongs to{" "}
        <ReplayPrivate>
          <WorkspaceRef
            workspace={home}
            card={<WorkspaceCard workspace={home} personal={personal} />}
          />
        </ReplayPrivate>
      </TaskBanner>
    ),
    dialog: moving.dialog,
  };
}
