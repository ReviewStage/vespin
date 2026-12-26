import { samePullRequest } from "@repo/features/link-grammar";

interface ListedTaskPullRequests {
  readonly taskId: string;
  readonly pullRequests: readonly {
    readonly url?: string | undefined;
    readonly agentId?: string | undefined;
  }[];
}

export interface ListedPullRequestOwner {
  readonly taskId: string;
  readonly agentId: string | undefined;
}

export function listedPullRequestOf(
  href: string,
  tasks: Iterable<ListedTaskPullRequests>,
): ListedPullRequestOwner | undefined {
  for (const task of tasks) {
    const line = task.pullRequests.find(
      ({ url }) => url !== undefined && samePullRequest(url, href),
    );

    if (line !== undefined) return { taskId: task.taskId, agentId: line.agentId };
  }

  return undefined;
}
