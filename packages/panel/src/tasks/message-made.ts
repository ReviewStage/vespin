import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
import {
  MADE_TREE,
  type MadeAgentRow,
  type MadePullRequest,
  type MadeTaskRow,
  type MadeThreadRow,
  type MessagesMade,
  messagesMade,
  NOTHING_MADE,
} from "@repo/features/message-made-model";
import type { AppInboxItems } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import { eq, inArray, useLiveQuery } from "@tanstack/react-db";
import { useMemo } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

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

interface PostedThread {
  readonly item: InboxItem;
  readonly taskId: string | null;
}

const NO_THREADS: readonly PostedThread[] = [];

function threadsFrom(
  fed: AppInboxItems | undefined,
  managerId: string | undefined,
): readonly PostedThread[] {
  if (fed === undefined || managerId === undefined) return NO_THREADS;
  const from = (item: InboxItem) => item.fromMessage?.agentId === managerId;

  const threads = [
    ...Object.entries(fed[INBOX_SCOPE_KIND.TASK]).flatMap(([taskId, items]) =>
      items.filter(from).map((item) => ({ item, taskId })),
    ),
    ...Object.values(fed.agents ?? {}).flatMap((items) =>
      items.filter(from).map((item) => ({ item, taskId: null })),
    ),
  ];

  return threads.length === 0 ? NO_THREADS : threads;
}

function useMadeThreads(managerId: string | undefined): readonly MadeThreadRow[] {
  const { tasks, agents } = useTaskListCollections();
  const fed = heldValue(useInboxItems(INBOX_ITEMS_REACH.WHOLE, managerId !== undefined));
  const posted = useMemo(() => threadsFrom(fed, managerId), [fed, managerId]);

  const taskIds = useMemo(
    () => [...new Set(posted.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])))],
    [posted],
  );

  const agentIds = useMemo(
    () =>
      managerId === undefined || posted.length === 0
        ? NO_IDS
        : [...new Set([managerId, ...posted.map(({ item }) => item.agentId)])],
    [posted, managerId],
  );

  const { data: placedTasks } = useLiveQuery((q) =>
    taskIds.length > 0
      ? q
          .from({ task: tasks })
          .where(({ task }) => inArray(task.id, taskIds))
          .select(({ task }) => ({ id: task.id, workspaceId: task.workspaceId }))
      : undefined,
  );

  const { data: placedAgents } = useLiveQuery((q) =>
    agentIds.length > 0
      ? q
          .from({ agent: agents })
          .where(({ agent }) => inArray(agent.id, [...agentIds]))
          .select(({ agent }) => ({ id: agent.id, workspaceId: agent.workspaceId }))
      : undefined,
  );

  return useMemo(() => {
    const taskWorkspaces = new Map((placedTasks ?? []).map((task) => [task.id, task.workspaceId]));

    const agentWorkspaces = new Map(
      (placedAgents ?? []).map((agent) => [agent.id, agent.workspaceId]),
    );

    const managerWorkspace = managerId === undefined ? undefined : agentWorkspaces.get(managerId);

    return posted.flatMap(({ item, taskId }) => {
      const workspaceId =
        (taskId === null ? undefined : taskWorkspaces.get(taskId)) ??
        agentWorkspaces.get(item.agentId) ??
        managerWorkspace;

      return workspaceId === undefined
        ? []
        : [
            {
              id: item.id,
              title: item.title,
              workspaceId,
              createdAt: item.postedAt,
              fromMessage: item.fromMessage,
              agentId: item.agentId,
              taskId,
            },
          ];
    });
  }, [posted, placedTasks, placedAgents, managerId]);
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
  const threads = useMadeThreads(managerId);

  return useMemo(() => {
    if (managerId === undefined) return NOTHING_IN_CHAT;

    const rows = {
      managerId,
      tree: MADE_TREE.NESTED,
      tasks: madeTasks ?? [],
      agents: madeAgents ?? [],
      pullRequests,
      threads,
    };

    return { own: messagesMade(rows), rolled: messagesMade({ ...rows, rolled: true }) };
  }, [managerId, madeTasks, madeAgents, pullRequests, threads]);
}
