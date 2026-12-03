import { useQuery } from "@tanstack/react-query";
import { appStateQuery, selectRefusedAgents, selectTaskSendRefused } from "../use-app-state.js";

const NONE: readonly string[] = [];

export function useFailedAgents(): readonly string[] {
  return useQuery({ ...appStateQuery, select: selectRefusedAgents }).data ?? NONE;
}

export function useTaskSendFailed(taskId: string): boolean {
  return useQuery({ ...appStateQuery, select: selectTaskSendRefused(taskId) }).data === true;
}
