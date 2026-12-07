import { and, isNull, isUndefined, not, useLiveQuery } from "@tanstack/react-db";
import { type ReactNode, useCallback, useMemo } from "react";
import { AutomationDirectory } from "../automation-directory.js";
import { useAutomationsDoor } from "../places/routed-doors.js";
import { useTaskListCollections, useTaskListRows } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";

function useNamesAutomation(tasks: Pick<TasksControl, "agentsCarried" | "activeTaskId">): boolean {
  const collections = useTaskListCollections();
  const rows = useTaskListRows();

  const { data: runs } = useLiveQuery((q) =>
    q
      .from({ agent: collections.agents })
      .where(({ agent }) => and(not(isUndefined(agent.automationId)), not(isNull(agent.taskId))))
      .select(({ agent }) => ({
        id: agent.id,
        taskId: agent.taskId,
        archivedAt: agent.archivedAt,
      })),
  );

  const ran = useMemo(() => {
    const any = new Set<string>();
    const standing = new Set<string>();

    for (const { taskId, archivedAt } of runs ?? []) {
      if (taskId === null) continue;
      any.add(taskId);

      if (archivedAt === undefined) standing.add(taskId);
    }

    return { any, standing: [...standing] };
  }, [runs]);

  return (
    (tasks.activeTaskId !== undefined && ran.any.has(tasks.activeTaskId)) ||
    (tasks.agentsCarried && ran.standing.some((taskId) => rows.task(taskId) !== undefined))
  );
}

export function ListedAutomations({
  tasks,
  children,
}: {
  tasks: TasksControl;
  children: ReactNode;
}): React.JSX.Element {
  const { open: onOpen } = useAutomationsDoor(tasks);
  const wanted = useNamesAutomation(tasks);

  const openAutomation = useCallback(
    (automationId: string) => onOpen({ kind: AUTOMATIONS_PAGE.EDIT, automationId }),
    [onOpen],
  );

  return (
    <AutomationDirectory workspace={tasks.workspace} wanted={wanted} onOpen={openAutomation}>
      {children}
    </AutomationDirectory>
  );
}
