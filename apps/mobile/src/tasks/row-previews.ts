import { AGENT_KIND, AGENT_MACHINE, type ListedAgent } from "@repo/features/agent-wire";
import type { Entity } from "@repo/features/entity-kind";
import { managerCardCounts } from "@repo/features/manager-overview-model";
import { storedTitle } from "@repo/features/plain-words";
import { inAgentListOrder } from "@repo/features/task-agents-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { type ChipNamed, type RowPreview, runsOnGlyph } from "@repo/ui-native";
import { useMemo } from "react";
import { agentLabelOf } from "../agents/agent-label.js";
import { useManagerNames } from "../agents/use-manager-names.js";
import { useAppState, useWorkspaces } from "../host/use-app-state.js";
import { useInboxWaiting } from "../inbox/inbox-groups.js";
import { useInboxRow } from "../inbox/inbox-rows.js";
import { useRowLinkNames } from "../inbox/preview-link-names.js";
import { useMemberFaces } from "../member-pictures.js";
import {
  agentRowPreview,
  chipCardIds,
  inboxRowPreview,
  managerRowPreview,
  taskRowPreview,
} from "./row-preview-facts.js";
import {
  useAgentPullRequestRow,
  useAgentPullRequestsOf,
  useAgentRow,
  useAgentsOnTasks,
  useAgentsStartedBy,
  useTaskRow,
} from "./task-windows.js";

type PreviewNow = () => RowPreview;

const NO_IDS: readonly string[] = [];

export function useManagerRowPreview(agent: ListedAgent | undefined): PreviewNow | undefined {
  const agentId = agent?.id;
  const workspaceId = agent?.workspaceId;
  const managerNames = useManagerNames();
  const started = useAgentsStartedBy(agentId);

  const pullRequests = useAgentPullRequestsOf(
    useMemo(() => started.map(({ id }) => id), [started]),
  );

  const { byAgent } = useInboxWaiting(workspaceId);
  const waiting = agentId === undefined ? 0 : (byAgent.get(agentId) ?? 0);
  const readerId = useAppState(selectInboxReader);
  const workspaces = useWorkspaces();
  const shared = (workspaces.find((each) => each.id === workspaceId)?.memberCount ?? 1) > 1;

  return useMemo(() => {
    const face = agent?.face;

    if (agent === undefined || face === undefined) return undefined;

    const counts = managerCardCounts({
      managerId: agent.id,
      agents: started,
      pullRequests: pullRequests.map((each) => ({
        agentId: each.agentId,
        state: each.pullRequest.state,
      })),
      waiting,
    });

    const name = managerNames.nameOf(agent);

    return () => managerRowPreview(agent, face, { name, readerId, shared, counts });
  }, [agent, managerNames, started, pullRequests, waiting, readerId, shared]);
}

function useTaskChipPreview(task: TaskSummary | undefined): PreviewNow | undefined {
  const taskId = task?.id;
  const ids = useMemo(() => (taskId === undefined ? NO_IDS : [taskId]), [taskId]);
  const agents = useAgentsOnTasks(ids, false);
  const { byTask } = useInboxWaiting(task?.workspaceId);
  const workspaces = useWorkspaces();

  return useMemo(
    () =>
      task === undefined
        ? undefined
        : () =>
            taskRowPreview(
              task,
              workspaces.find((each) => each.id === task.workspaceId),
              {
                waiting: byTask.get(task.id) ?? 0,
                agents: inAgentListOrder(agents, (agent) => agent),
              },
            ),
    [task, workspaces, byTask, agents],
  );
}

function useAgentChipPreview(agent: ListedAgent | undefined): PreviewNow | undefined {
  const managerNames = useManagerNames();
  const task = useTaskRow(agent?.taskId ?? undefined);
  const pullRequest = useAgentPullRequestRow(agent?.id)?.pullRequest;
  const { byAgent } = useInboxWaiting(agent?.workspaceId);

  return useMemo(
    () =>
      agent === undefined
        ? undefined
        : () =>
            agentRowPreview(agent, {
              name: managerNames.nameOf(agent),
              task,
              waiting: byAgent.get(agent.id) ?? 0,
              pullRequest,
              runsOnGlyph:
                agent.machine === AGENT_MACHINE.DEVICE ? undefined : runsOnGlyph({ cloud: true }),
            }),
    [agent, managerNames, task, byAgent, pullRequest],
  );
}

function useThreadChipPreview(itemId: string | undefined): PreviewNow | undefined {
  const item = useInboxRow(itemId);
  const links = useRowLinkNames(item);
  const managerNames = useManagerNames();
  const agent = useAgentRow(item?.agentId);
  const task = useTaskRow(item?.taskId ?? undefined);
  const member = useMemberFaces();
  const readerId = useAppState(selectInboxReader);

  return useMemo(() => {
    if (item === undefined || (item.taskId !== null && task === undefined)) return undefined;
    const { name: agentName, harness } = agentLabelOf(agent, managerNames);

    return () =>
      inboxRowPreview(item, {
        title: storedTitle(item.title, links),
        task: task ?? { name: agentName },
        agentName,
        harness,
        readerId,
        pictureOf: (userId) => (userId === undefined ? undefined : member(userId)?.picture),
      });
  }, [item, links, managerNames, agent, task, member, readerId]);
}

export function useChipCard(
  entity: Entity | undefined,
  rows: { readonly task: TaskSummary | undefined; readonly agent: ListedAgent | undefined },
): ChipNamed["card"] {
  const { taskId, agentId, itemId } = chipCardIds(entity);
  const agent = agentId === undefined ? undefined : rows.agent;
  const manager = agent?.kind === AGENT_KIND.MANAGER && agent.face !== undefined;
  const ofTask = useTaskChipPreview(taskId === undefined ? undefined : rows.task);
  const ofManager = useManagerRowPreview(manager ? agent : undefined);
  const ofAgent = useAgentChipPreview(manager ? undefined : agent);
  const ofThread = useThreadChipPreview(itemId);
  const preview = ofTask ?? ofManager ?? ofAgent ?? ofThread;

  return useMemo(() => (preview === undefined ? undefined : { preview }), [preview]);
}
