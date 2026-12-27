import {
  MADE_TREE,
  type MadeAgentRow,
  type MadePullRequest,
  type MadeTaskRow,
  type MessagesMade,
  messagesMade,
  NOTHING_MADE,
} from "@repo/features/message-made-model";
import { eq, inArray, useLiveQuery } from "@tanstack/react-db";
import { useMemo } from "react";
import { useTaskListCollections } from "../task-list-collections.js";

const NO_IDS: readonly string[] = [];

function useMadePullRequests(
  taskIds: readonly string[],
  agentIds: readonly string[],
): readonly MadePullRequest[] {
  const { agentPullRequests, taskPullRequests } = useTaskListCollections();

  const { data: byAgent } = useLiveQuery((q) =>
    agentIds.length > 0
      ? q
          .from({ listed: agentPullRequests })
          .where(({ listed }) => inArray(listed.agentId, [...agentIds]))
      : undefined,
  );

  const { data: byTask } = useLiveQuery((q) =>
    taskIds.length > 0
      ? q.from({ held: taskPullRequests }).where(({ held }) => inArray(held.taskId, [...taskIds]))
      : undefined,
  );

  return useMemo(
    () => [
      ...(byAgent ?? []).map((listed) => ({
        url: listed.pullRequest.url,
        agentId: listed.agentId,
        taskId: listed.taskId,
      })),
      ...(byTask ?? []).flatMap((held) =>
        held.pullRequests.flatMap((line) =>
          line.url === undefined
            ? []
            : [{ url: line.url, agentId: line.agentId, taskId: held.taskId }],
        ),
      ),
    ],
    [byAgent, byTask],
  );
}

function tasksOf(
  tasks: readonly MadeTaskRow[] | undefined,
  agents: readonly MadeAgentRow[] | undefined,
): readonly string[] {
  const ids = new Set([
    ...(tasks ?? []).map((task) => task.id),
    ...(agents ?? []).flatMap((agent) => (agent.taskId === null ? [] : [agent.taskId])),
  ]);

  return ids.size === 0 ? NO_IDS : [...ids];
}

function idsOf(rows: readonly MadeAgentRow[] | undefined): readonly string[] {
  return rows === undefined || rows.length === 0 ? NO_IDS : rows.map((row) => row.id);
}

export interface ChatMade {
  readonly own: MessagesMade;
  readonly rolled: MessagesMade;
}

const NOTHING_IN_CHAT: ChatMade = { own: NOTHING_MADE, rolled: NOTHING_MADE };

export function useMessagesMade(managerId: string | undefined): ChatMade {
  const { tasks, agents } = useTaskListCollections();

  const { data: madeTasks } = useLiveQuery((q) =>
    managerId === undefined
      ? undefined
      : q
          .from({ task: tasks })
          .where(({ task }) => eq(task.fromMessage?.agentId, managerId))
          .select(({ task }) => ({
            id: task.id,
            workspaceId: task.workspaceId,
            createdAt: task.createdAt,
            fromMessage: task.fromMessage,
            parentTaskId: task.parentTaskId,
            creatorAgentId: task.origin?.agentId,
          })),
  );

  const { data: madeAgents } = useLiveQuery((q) =>
    managerId === undefined
      ? undefined
      : q
          .from({ agent: agents })
          .where(({ agent }) => eq(agent.fromMessage?.agentId, managerId))
          .select(({ agent }) => ({
            id: agent.id,
            workspaceId: agent.workspaceId,
            taskId: agent.taskId,
            createdAt: agent.createdAt,
            fromMessage: agent.fromMessage,
            startedByAgentId: agent.startedByAgentId,
          })),
  );

  const taskIds = useMemo(() => tasksOf(madeTasks, madeAgents), [madeTasks, madeAgents]);
  const agentIds = useMemo(() => idsOf(madeAgents), [madeAgents]);
  const pullRequests = useMadePullRequests(taskIds, agentIds);

  return useMemo(() => {
    if (managerId === undefined) return NOTHING_IN_CHAT;

    const rows = {
      managerId,
      tree: MADE_TREE.NESTED,
      tasks: madeTasks ?? [],
      agents: madeAgents ?? [],
      pullRequests,
    };

    return { own: messagesMade(rows), rolled: messagesMade({ ...rows, rolled: true }) };
  }, [managerId, madeTasks, madeAgents, pullRequests]);
}
