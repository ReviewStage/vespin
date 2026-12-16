import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
import { linkWorkspaceStep } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MADE_TREE,
  type MadeAgentRow,
  type MadePullRequest,
  type MadeTaskRow,
  type MadeThreadRow,
  type MadeThreadSource,
  type MessagesMade,
  madeThreadRowsOf,
  messagesMade,
  NOTHING_MADE,
} from "@repo/features/message-made-model";
import type { AppInboxItems, AppState } from "@repo/host/app-state";
import { selectInboxHoldings, selectWorkspaces } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import type { WorkspaceStepOf } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxRows } from "../inbox/inbox-rows.js";
import {
  useAgentPullRequestsOf,
  useAgentRowsOf,
  useAgentWindow,
  useTaskPullRequestsOf,
  useTaskRowsOf,
  useTaskWindow,
} from "../tasks/task-windows.js";

const NO_IDS: readonly string[] = [];

const NO_THREADS: readonly MadeThreadSource[] = [];

const WHOLE_INBOX: InboxReach = { kind: INBOX_REACH.WHOLE };

function selectNothing(): undefined {
  return undefined;
}

function selectInboxRows(state: AppState): AppInboxItems | undefined {
  return state[LIVE_READ.INBOX_ITEMS].rows ?? undefined;
}

function appStateThreadsFrom(
  fed: AppInboxItems | undefined,
  managerId: string | undefined,
): readonly MadeThreadSource[] {
  if (fed === undefined || managerId === undefined) return NO_THREADS;
  const from = (item: InboxItem) => item.fromMessage?.agentId === managerId;

  const threads: MadeThreadSource[] = [
    ...Object.entries(fed[INBOX_SCOPE_KIND.TASK]).flatMap(([taskId, items]) =>
      items.filter(from).map((item) => ({
        id: item.id,
        title: item.title,
        postedAt: item.postedAt,
        fromMessage: item.fromMessage,
        agentId: item.agentId,
        taskId,
      })),
    ),
    ...Object.values(fed.agents ?? {}).flatMap((items) =>
      items.filter(from).map((item) => ({
        id: item.id,
        title: item.title,
        postedAt: item.postedAt,
        fromMessage: item.fromMessage,
        agentId: item.agentId,
        taskId: null,
      })),
    ),
  ];

  return threads.length === 0 ? NO_THREADS : threads;
}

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

  const { data: told } = useQuery({
    ...appStateQuery,
    enabled: managerId !== undefined,
    select: managerId === undefined ? selectNothing : selectInboxHoldings,
  });

  const stored = told?.stored === true;
  const storedRows = useInboxRows(stored && managerId !== undefined ? WHOLE_INBOX : undefined);

  const { data: inboxRows } = useQuery({
    ...appStateQuery,
    enabled: managerId !== undefined,
    select: managerId === undefined ? selectNothing : selectInboxRows,
  });

  const posted = useMemo((): readonly MadeThreadSource[] => {
    if (managerId === undefined) return NO_THREADS;

    if (stored) {
      const matched = (storedRows ?? []).filter((row) => row.fromMessage?.agentId === managerId);

      return matched.length === 0
        ? NO_THREADS
        : matched.map((row) => ({
            id: row.id,
            title: row.title,
            postedAt: row.postedAt,
            fromMessage: row.fromMessage,
            agentId: row.agentId,
            taskId: row.taskId,
          }));
    }

    return appStateThreadsFrom(inboxRows, managerId);
  }, [stored, storedRows, inboxRows, managerId]);

  const threadTaskIds = useMemo(() => {
    const ids = [...new Set(posted.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])))];

    return ids.length === 0 ? NO_IDS : ids;
  }, [posted]);

  const threadAgentIds = useMemo(() => {
    if (managerId === undefined || posted.length === 0) return NO_IDS;

    return [...new Set([managerId, ...posted.map((thread) => thread.agentId)])];
  }, [posted, managerId]);

  const placedTasks = useTaskRowsOf(threadTaskIds);
  const placedAgents = useAgentRowsOf(threadAgentIds);

  const threads: readonly MadeThreadRow[] = useMemo(() => {
    if (posted.length === 0) return [];
    const taskWorkspaces = new Map(placedTasks.map((task) => [task.id, task.workspaceId]));
    const agentWorkspaces = new Map(placedAgents.map((agent) => [agent.id, agent.workspaceId]));
    const managerWorkspace = managerId === undefined ? undefined : agentWorkspaces.get(managerId);

    return madeThreadRowsOf(posted, taskWorkspaces, agentWorkspaces, managerWorkspace);
  }, [posted, placedTasks, placedAgents, managerId]);

  return useMemo(() => {
    if (managerId === undefined) return NOTHING_IN_CHAT;

    const rows = {
      managerId,
      tree: MADE_TREE.NESTED,
      tasks: madeTasks,
      agents: madeAgents,
      pullRequests,
      threads,
    };

    return { own: messagesMade(rows), rolled: messagesMade({ ...rows, rolled: true }) };
  }, [managerId, madeTasks, madeAgents, pullRequests, threads]);
}
