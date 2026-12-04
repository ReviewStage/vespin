import { type ChipPullRequestOf, syncedPullRequestAt } from "@repo/ui-native";
import { useCallback } from "react";
import { useTaskAgentPullRequests } from "./task-windows.js";

export function useChipPullRequests(taskId: string | undefined): ChipPullRequestOf {
  const pullRequests = useTaskAgentPullRequests(taskId);

  return useCallback((page: string) => syncedPullRequestAt(pullRequests, page), [pullRequests]);
}
