import { and, eq, isNull, isUndefined, not, useLiveQuery } from "@tanstack/react-db";
import { type ReactNode, useCallback } from "react";
import { AutomationDirectory } from "../automation-directory.js";
import { useAutomationsDoor } from "../places/routed-doors.js";
import { useTaskListCollections, useTaskListRows } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";

function useNamesAutomation(tasks: TasksControl): boolean {
  const collections = useTaskListCollections();
  const rows = useTaskListRows();

  const { data: started } = useLiveQuery((q) =>
    tasks.agentsCarried
      ? q
          .from({ agent: collections.agents })
          .where(({ agent }) =>
            and(
              not(isUndefined(agent.automationId)),
              isUndefined(agent.archivedAt),
              not(isNull(agent.taskId)),
            ),
          )
          .select(({ agent }) => ({ id: agent.id, taskId: agent.taskId }))
      : undefined,
  );

  const listed = (started ?? []).some(
    ({ taskId }) => taskId !== null && rows.task(taskId) !== undefined,
  );

  const openTaskId = tasks.activeTaskId;

  const { data: openRuns } = useLiveQuery((q) =>
    openTaskId === undefined
      ? undefined
      : q
          .from({ agent: collections.agents })
          .where(({ agent }) =>
            and(eq(agent.taskId, openTaskId), not(isUndefined(agent.automationId))),
          )
          .select(({ agent }) => ({ id: agent.id })),
  );

  return listed || (openRuns ?? []).length > 0;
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
