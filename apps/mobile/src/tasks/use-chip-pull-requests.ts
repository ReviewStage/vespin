import type { AgentPullRequest } from "@repo/features/agent-wire";
import { type ChipPullRequestOf, syncedPullRequestAt } from "@repo/ui-native";
import { useCallback, useMemo } from "react";
import { useAgentPullRequestsOnTasks } from "./task-windows.js";

const NO_TASKS: readonly string[] = [];

/** The pull requests a task's own agents opened, as its rows hold them, by the GitHub page a chip names, for a page's `ChipPullRequestsProvider`; none on no task. */
export function useChipPullRequests(taskId: string | undefined): ChipPullRequestOf {
  const listed = useAgentPullRequestsOnTasks(taskId === undefined ? NO_TASKS : [taskId]);

  const pullRequests = useMemo(
    (): readonly AgentPullRequest[] => listed.map((each) => each.pullRequest),
    [listed],
  );

  return useCallback((page: string) => syncedPullRequestAt(pullRequests, page), [pullRequests]);
}
