import { eq, inArray, or, useLiveQuery } from "@tanstack/react-db";
import { useMemo } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import {
  type MadePullRequest,
  type MadeRow,
  type MessagesMade,
  messagesMade,
  NOTHING_MADE,
} from "./message-made-model.js";

const NO_IDS: readonly string[] = [];

function useMadePullRequests(
  taskIds: readonly string[],
  agentIds: readonly string[],
): readonly MadePullRequest[] {
  const { agentPullRequests, taskPullRequests } = useTaskListCollections();
  const asks = taskIds.length > 0 || agentIds.length > 0;

  const { data: byAgent } = useLiveQuery((q) =>
    asks
      ? q
          .from({ listed: agentPullRequests })
          .where(({ listed }) =>
            or(inArray(listed.agentId, [...agentIds]), inArray(listed.taskId, [...taskIds])),
          )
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

function idsOf(rows: readonly MadeRow[] | undefined): readonly string[] {
  return rows === undefined || rows.length === 0 ? NO_IDS : rows.map((row) => row.id);
}

export function useMessagesMade(managerId: string | undefined): MessagesMade {
  const { tasks, agents } = useTaskListCollections();

  const { data: madeTasks } = useLiveQuery((q) =>
    managerId === undefined
      ? undefined
      : q
          .from({ task: tasks })
          .where(({ task }) => eq(task.fromMessage?.agentId, managerId))
          .select(({ task }) => ({
            id: task.id,
            createdAt: task.createdAt,
            fromMessage: task.fromMessage,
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
            taskId: agent.taskId,
            createdAt: agent.createdAt,
            fromMessage: agent.fromMessage,
          })),
  );

  const taskIds = useMemo(() => idsOf(madeTasks), [madeTasks]);
  const agentIds = useMemo(() => idsOf(madeAgents), [madeAgents]);
  const pullRequests = useMadePullRequests(taskIds, agentIds);

  return useMemo(
    () =>
      managerId === undefined
        ? NOTHING_MADE
        : messagesMade({
            managerId,
            tasks: madeTasks ?? [],
            agents: madeAgents ?? [],
            pullRequests,
          }),
    [managerId, madeTasks, madeAgents, pullRequests],
  );
}
