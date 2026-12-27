import type { ListedAgent } from "@repo/features/agent-wire";
import { agentsOfTask } from "@repo/features/task-agents-model";
import type { TaskPullRequestLine, TaskPullRequests } from "@repo/features/task-wire";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useMemo } from "react";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";

interface TaskWork {
  readonly agents: readonly ListedAgent[];
  readonly pullRequests: readonly TaskPullRequestLine[];
}

const NO_PULL_REQUESTS: readonly TaskPullRequestLine[] = [];

export function useTaskWork(taskId: string): TaskWork {
  const { agents } = useTaskListCollections();
  const pullRequests = useTaskPullRequests(taskId);

  const { data: onTask } = useLiveQuery((q) =>
    q.from({ agent: agents }).where(({ agent }) => eq(agent.taskId, taskId)),
  );

  return useMemo(
    () => ({ agents: agentsOfTask(onTask, taskId), pullRequests }),
    [onTask, taskId, pullRequests],
  );
}

export function useTaskPullRequests(taskId: string | undefined): readonly TaskPullRequestLine[] {
  const { taskPullRequests } = useTaskListCollections();

  return useTaskListRow(taskPullRequests, taskId)?.pullRequests ?? NO_PULL_REQUESTS;
}

export function useTaskAgent(agentId: string): ListedAgent | undefined {
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);

  return agent?.archivedAt === undefined ? agent : undefined;
}

export function useListedTaskPullRequests(): readonly TaskPullRequests[] {
  const { taskPullRequests } = useTaskListCollections();

  return useLiveQuery((q) => q.from({ listed: taskPullRequests })).data;
}
