import {
  AGENT_BOUNDS,
  AGENT_STATUS,
  type AgentSummary,
  type ListedAgent,
} from "@repo/features/agent-wire";
import type { ListedPullRequest } from "@repo/features/task-wire";
import { isManager } from "@repo/features/workspace-managers-model";
import type { TaskListCollections } from "@repo/host/task-list-following";
import {
  and,
  caseWhen,
  coalesce,
  eq,
  inArray,
  isUndefined,
  useLiveQuery,
} from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  useTaskListCollections,
  useTaskListComplete,
  useTaskListRow,
} from "../task-list-collections.js";
import {
  AGENTS_LISTED,
  type AgentsListed,
  appStateQuery,
  selectAgentsListed,
} from "../use-app-state.js";

export type WorkspaceAgents =
  | { readonly agents: readonly AgentSummary[] }
  | { readonly failed: true }
  | undefined;

const AGENTS_FAILED = { failed: true } as const;

const RUN_STATUSES: readonly ListedAgent["status"][] = [
  AGENT_STATUS.STARTING,
  AGENT_STATUS.RUNNING,
];

const NO_TASK_IDS: readonly string[] = [];

function newestFirst(a: ListedAgent, b: ListedAgent): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;

  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function newestOf(
  listed: AgentsListed | undefined,
  unarchived: readonly ListedAgent[],
  repository: string | null,
): WorkspaceAgents {
  if (listed !== AGENTS_LISTED.CARRIED) {
    return listed === AGENTS_LISTED.FAILED ? AGENTS_FAILED : undefined;
  }

  const repositoryNamed = repository?.toLowerCase();

  const matched = unarchived.filter(
    (agent) => repositoryNamed === undefined || agent.repository?.toLowerCase() === repositoryNamed,
  );

  const managers = matched.filter(isManager);

  const newest = matched
    .filter((agent) => !isManager(agent))
    .toSorted(newestFirst)
    .slice(0, AGENT_BOUNDS.MAX_WORKSPACE_AGENTS);

  return { agents: [...managers, ...newest].toSorted(newestFirst) };
}

export function workspaceAgentsNow(
  collections: { readonly agents: { readonly toArray: readonly ListedAgent[] } },
  listed: AgentsListed | undefined,
  workspaceId: string,
  repository: string | null,
): WorkspaceAgents {
  const unarchived = collections.agents.toArray.filter(
    (agent) => agent.workspaceId === workspaceId && agent.archivedAt === undefined,
  );

  return newestOf(listed, unarchived, repository);
}

export function useAgentsListed(): AgentsListed | undefined {
  return useQuery({ ...appStateQuery, select: selectAgentsListed }).data;
}

export function useUnarchivedAgents(
  workspaceId: string | undefined,
): readonly ListedAgent[] | undefined {
  const { agents } = useTaskListCollections();

  const { data } = useLiveQuery((q) =>
    workspaceId === undefined
      ? undefined
      : q
          .from({ agent: agents })
          .where(({ agent }) =>
            and(eq(agent.workspaceId, workspaceId), isUndefined(agent.archivedAt)),
          ),
  );

  return workspaceId === undefined ? undefined : data;
}

export function useWorkspaceAgents(
  workspaceId: string | undefined,
  repository: string | null,
): WorkspaceAgents {
  const listed = useQuery({ ...appStateQuery, select: selectAgentsListed }).data;
  const unarchived = useUnarchivedAgents(workspaceId);

  return useMemo(
    () =>
      workspaceId === undefined || unarchived === undefined
        ? undefined
        : newestOf(listed, unarchived, repository),
    [listed, unarchived, workspaceId, repository],
  );
}

export function listedAgentIn(
  collections: Pick<TaskListCollections, "agents">,
  agentId: string,
): ListedAgent | undefined {
  return collections.agents.get(agentId);
}

export type AgentsStartedBy = { readonly userId: string } | { readonly agentId: string };

export function useAgentsStartedBy(
  carried: boolean,
  by: AgentsStartedBy,
): readonly ListedAgent[] | undefined {
  const { agents } = useTaskListCollections();
  const reads = useTaskListComplete() && carried;
  const userId = "userId" in by ? by.userId : undefined;
  const agentId = "agentId" in by ? by.agentId : undefined;

  const { data } = useLiveQuery((q) => {
    if (!reads) return undefined;
    const all = q.from({ agent: agents });

    const theirs =
      userId === undefined
        ? all.where(({ agent }) => eq(agent.startedByAgentId, agentId))
        : all.where(({ agent }) => eq(agent.startedBy?.userId, userId));

    return theirs
      .orderBy(({ agent }) => agent.createdAt)
      .orderBy(({ agent }) => agent.id, { stringSort: "lexical" })
      .select(({ agent }) => ({
        id: agent.id,
        taskId: agent.taskId,
        status: agent.status,
        archivedAt: agent.archivedAt,
        startedBy: agent.startedBy?.userId,
        startedByAgentId: agent.startedByAgentId,
        movedAt: coalesce(
          caseWhen(inArray(agent.status, [...RUN_STATUSES]), agent.runStartedAt, agent.settledAt),
          agent.runStartedAt,
          agent.createdAt,
        ),
      }));
  });

  return useMemo(
    () =>
      data?.flatMap((row): ListedAgent[] => {
        const agent = agents.get(row.id);

        return agent === undefined ? [] : [agent];
      }),
    [data, agents],
  );
}

export function agentTaskIds(agents: readonly ListedAgent[] | undefined): readonly string[] {
  if (agents === undefined || agents.length === 0) return NO_TASK_IDS;
  const ids = new Set<string>();

  for (const { taskId } of agents) if (taskId !== null) ids.add(taskId);

  return [...ids];
}

export function useListedAgentPullRequests(
  carried: boolean,
): readonly ListedPullRequest[] | undefined {
  const { agentPullRequests } = useTaskListCollections();
  const reads = useTaskListComplete() && carried;

  const { data } = useLiveQuery((q) => (reads ? q.from({ listed: agentPullRequests }) : undefined));

  return data;
}

export function useListedAgent(agentId: string | null): AgentSummary | undefined {
  const { agents } = useTaskListCollections();

  return useTaskListRow(agents, agentId ?? undefined);
}

export function useSandboxOpen(agentId: string | null): boolean | undefined {
  const { agents } = useTaskListCollections();

  return useTaskListRow(agents, agentId ?? undefined)?.sandboxOpen;
}
