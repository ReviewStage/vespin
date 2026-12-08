import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";

export type WorkspaceStepOf = (workspaceId: string) => string | undefined;

export function useWorkspaceStepOf(): WorkspaceStepOf {
  const workspaces = useAppStateSlice(selectWorkspaces);

  return (workspaceId) => {
    const workspace = workspaces?.find((each) => each.id === workspaceId);

    return workspace?.slug ?? workspace?.id;
  };
}

export function useAgentWorkspaceStep(agentId: string): string | undefined {
  const workspaceId = useTaskListRow(useTaskListCollections().agents, agentId)?.workspaceId;
  const stepOf = useWorkspaceStepOf();

  return workspaceId === undefined ? undefined : stepOf(workspaceId);
}
