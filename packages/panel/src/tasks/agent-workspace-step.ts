import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";

export function useAgentWorkspaceStep(agentId: string): string | undefined {
  const workspaceId = useTaskListRow(useTaskListCollections().agents, agentId)?.workspaceId;
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === workspaceId);

  return workspace?.slug ?? workspace?.id;
}
