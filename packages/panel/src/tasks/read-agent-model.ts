import type { ReactNode } from "react";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";

function useListedModel(agentId: string): string | undefined {
  return useTaskListRow(useTaskListCollections().agents, agentId)?.model;
}

type ModelDrawer = (model: string | undefined) => ReactNode;

export function ReadAgentModel({
  agentId,
  children,
}: {
  agentId: string;
  children: ModelDrawer;
}): ReactNode {
  return children(useListedModel(agentId));
}
