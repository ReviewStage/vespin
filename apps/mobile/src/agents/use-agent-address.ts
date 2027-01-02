import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";

import { useWorkspaces } from "../host/use-app-state.js";

export function useAgentAddress(
  agentId: string,
  workspaceId: string | undefined,
  taskId: string | undefined,
): string | undefined {
  const workspaces = useWorkspaces();
  const step = linkWorkspaceStep(workspaceId, workspaces);

  const place =
    taskId === undefined
      ? { kind: LINK_DESTINATION.AGENT, agentId }
      : { kind: LINK_DESTINATION.AGENT, taskId: taskId, agentId };

  return step === undefined ? undefined : linkOf(place, step);
}
