import type { AgentStatus } from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { agentName } from "@repo/features/model-label";
import type { TaskSummary } from "@repo/features/task-wire";
import { type Actor, type OriginAgent, originActor } from "@repo/ui/actor-model";
import { useLiveQuery } from "@tanstack/react-db";
import { useCallback, useMemo } from "react";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentActorState, providerOf } from "./agent-model.js";

interface ListedAgent {
  readonly id: string;
  readonly title: string | null;
  readonly model: string;
  readonly status: AgentStatus;
  readonly automationName?: string | undefined;
  readonly face?: ManagerFace | undefined;
}

function originAgentOf(
  agent: ListedAgent,
  taskId: string | null,
  taskNames: ReadonlyMap<string, string>,
): OriginAgent {
  const taskName = taskId === null ? undefined : taskNames.get(taskId);

  return {
    name: agentName(agent),
    provider: providerOf(agent.model),
    state: agentActorState(agent.status),
    ...(agent.face === undefined ? undefined : { face: agent.face }),
    ...(taskId === null || taskId === undefined ? undefined : { taskId }),
    ...(taskName === undefined ? undefined : { taskName }),
    ...(agent.automationName === undefined ? undefined : { automationName: agent.automationName }),
  };
}

const NO_TASK_NAMES: ReadonlyMap<string, string> = new Map();

function useOriginAgent(agentId: string | undefined): OriginAgent | undefined {
  const { tasks, agents } = useTaskListCollections();
  const agent = useTaskListRow(agents, agentId);
  const task = useTaskListRow(tasks, agent?.taskId ?? undefined);

  return useMemo(
    () =>
      agent === undefined
        ? undefined
        : originAgentOf(
            agent,
            agent.taskId,
            task === undefined ? NO_TASK_NAMES : new Map([[task.id, task.name]]),
          ),
    [agent, task],
  );
}

type OriginTask = Pick<TaskSummary, "origin">;

const NO_ORIGIN_AGENTS: ReadonlyMap<string, OriginAgent> = new Map();

export function useTaskOrigin(asked: boolean): (task: OriginTask) => Actor | undefined {
  const collections = useTaskListCollections();

  const { data: listedAgents } = useLiveQuery((q) =>
    asked
      ? q.from({ agent: collections.agents }).select(({ agent }) => ({
          id: agent.id,
          taskId: agent.taskId,
          title: agent.title,
          model: agent.model,
          status: agent.status,
          automationName: agent.automationName,
          face: agent.face,
        }))
      : undefined,
  );

  const { data: listedTasks } = useLiveQuery((q) =>
    asked
      ? q.from({ task: collections.tasks }).select(({ task }) => ({ id: task.id, name: task.name }))
      : undefined,
  );

  const agents = useMemo(() => {
    if (listedAgents === undefined || listedTasks === undefined) return NO_ORIGIN_AGENTS;
    const names = new Map(listedTasks.map((task) => [task.id, task.name]));

    return new Map(
      listedAgents.map((agent) => [agent.id, originAgentOf(agent, agent.taskId, names)]),
    );
  }, [listedAgents, listedTasks]);

  return useCallback(
    (task: OriginTask) => {
      const agentId = task.origin?.agentId;

      return originActor(task.origin, agentId === undefined ? undefined : agents.get(agentId));
    },
    [agents],
  );
}

export interface TaskMadeBy {
  readonly actor: Actor;
}

export function useTaskCreatorAgent(task: OriginTask): Actor | undefined {
  const agent = useOriginAgent(task.origin?.agentId);

  return originActor(
    task.origin,
    agent === undefined ? undefined : { ...agent, automationName: undefined },
  );
}

export function useTaskMaker(task: OriginTask): TaskMadeBy | undefined {
  const agent = useOriginAgent(task.origin?.agentId);
  const actor = originActor(task.origin, agent);

  return actor === undefined ? undefined : { actor };
}
