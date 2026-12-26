import { linkWorkspaceStep } from "@repo/features/link-grammar";
import {
  MADE_TREE,
  type MadeAgentRow,
  type MadePullRequest,
  type MadeTaskRow,
  type MessagesMade,
  messagesMade,
  NOTHING_MADE,
} from "@repo/features/message-made-model";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import type { WorkspaceStepOf } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import {
  useAgentPullRequestsOf,
  useAgentWindow,
  useTaskPullRequestsOf,
  useTaskWindow,
} from "../tasks/task-windows.js";

const NO_IDS: readonly string[] = [];

export interface ChatMade {
  readonly own: MessagesMade;
  readonly rolled: MessagesMade;
}

const NOTHING_IN_CHAT: ChatMade = { own: NOTHING_MADE, rolled: NOTHING_MADE };

export function useWorkspaceStepOf(): WorkspaceStepOf {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return useCallback(
    (workspaceId: string) => linkWorkspaceStep(workspaceId, workspaces),
    [workspaces],
  );
}

export function useMessagesMade(managerId: string | undefined): ChatMade {
  const taskWindow = useMemo(
    () =>
      managerId === undefined
        ? undefined
        : ({ kind: TASK_WINDOW.FROM_MANAGER, agentId: managerId } as const),
    [managerId],
  );

  const agentWindow = useMemo(
    () =>
      managerId === undefined
        ? undefined
        : ({ kind: AGENT_WINDOW.FROM_MANAGER, agentId: managerId } as const),
    [managerId],
  );

  const rawTasks = useTaskWindow(taskWindow);
  const rawAgents = useAgentWindow(agentWindow);

  const madeTasks: readonly MadeTaskRow[] = useMemo(
    () =>
      rawTasks.map((task) => ({
        id: task.id,
        workspaceId: task.workspaceId,
        createdAt: task.createdAt,
        fromMessage: task.fromMessage,
        parentTaskId: task.parentTaskId,
        creatorAgentId: task.origin?.agentId,
      })),
    [rawTasks],
  );

  const madeAgents: readonly MadeAgentRow[] = useMemo(
    () =>
      rawAgents.map((agent) => ({
        id: agent.id,
        workspaceId: agent.workspaceId,
        taskId: agent.taskId,
        createdAt: agent.createdAt,
        fromMessage: agent.fromMessage,
        startedByAgentId: agent.startedByAgentId,
      })),
    [rawAgents],
  );

  const taskIds = useMemo(() => {
    const ids = new Set([
      ...madeTasks.map((task) => task.id),
      ...madeAgents.flatMap((agent) => (agent.taskId === null ? [] : [agent.taskId])),
    ]);

    return ids.size === 0 ? NO_IDS : [...ids];
  }, [madeTasks, madeAgents]);

  const agentIds = useMemo(
    () => (madeAgents.length === 0 ? NO_IDS : madeAgents.map((agent) => agent.id)),
    [madeAgents],
  );

  const byAgent = useAgentPullRequestsOf(agentIds);
  const byTask = useTaskPullRequestsOf(taskIds);

  const pullRequests: readonly MadePullRequest[] = useMemo(
    () => [
      ...byAgent.map((listed) => ({
        url: listed.pullRequest.url,
        agentId: listed.agentId,
        taskId: listed.taskId,
      })),
      ...byTask.flatMap((held) =>
        held.pullRequests.flatMap((line) =>
          line.url === undefined
            ? []
            : [{ url: line.url, agentId: line.agentId, taskId: held.taskId }],
        ),
      ),
    ],
    [byAgent, byTask],
  );

  return useMemo(() => {
    if (managerId === undefined) return NOTHING_IN_CHAT;

    const rows = {
      managerId,
      tree: MADE_TREE.NESTED,
      tasks: madeTasks,
      agents: madeAgents,
      pullRequests,
    };

    return { own: messagesMade(rows), rolled: messagesMade({ ...rows, rolled: true }) };
  }, [managerId, madeTasks, madeAgents, pullRequests]);
}
