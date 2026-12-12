import type { TaskSummary } from "@repo/features/task-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import type { InboxChoice } from "./tasks/use-tasks-tab.js";

export function listedInboxChoice(
  chosen: InboxChoice | undefined,
  listed: {
    readonly workspace: Pick<Workspace, "id"> | undefined;
    readonly task: (taskId: string) => Pick<TaskSummary, "workspaceId"> | undefined;
  },
): InboxChoice | undefined {
  if (chosen === undefined || !("taskId" in chosen) || listed.workspace === undefined) {
    return chosen;
  }

  return listed.task(chosen.taskId)?.workspaceId === listed.workspace.id ? chosen : undefined;
}
