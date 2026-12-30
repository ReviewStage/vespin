import type { ListedAgent } from "@repo/features/agent-wire";
import { agentName } from "@repo/features/model-label";
import type { TaskSummary } from "@repo/features/task-wire";
import { type ChangeMessage, deepEquals } from "@tanstack/react-db";
import { useCallback, useMemo } from "react";
import { type Actor, type OriginAgent, originActor } from "../actor-model.js";
import {
  useTaskListCollections,
  useTaskListRow,
  useTaskListRowsOf,
} from "../task-list-collections.js";
import { agentActorState, providerOf } from "./agent-model.js";

function originAgentOf(agent: ListedAgent): OriginAgent {
  const { taskId } = agent;

  return {
    name: agentName(agent),
    provider: providerOf(agent.model),
    state: agentActorState(agent.status),
    ...(agent.face === undefined ? undefined : { face: agent.face }),
    ...(taskId === null ? undefined : { taskId }),
    ...(agent.automationName === undefined ? undefined : { automationName: agent.automationName }),
  };
}

function originAgentMoved(change: ChangeMessage<ListedAgent, string>): boolean {
  const was = change.previousValue;

  return (
    change.type !== "update" ||
    was === undefined ||
    !deepEquals(originAgentOf(was), originAgentOf(change.value))
  );
}

function useOriginAgent(agentId: string | undefined): OriginAgent | undefined {
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);

  return useMemo(() => (agent === undefined ? undefined : originAgentOf(agent)), [agent]);
}

type OriginTask = Pick<TaskSummary, "origin">;

export function useTaskOrigin(asked: boolean): (task: OriginTask) => Actor | undefined {
  const agentRows = useTaskListRowsOf(useTaskListCollections().agents, originAgentMoved, asked);

  return useCallback(
    (task: OriginTask) => {
      const agentId = task.origin?.agentId;
      const agent = agentId === undefined ? undefined : agentRows.read(agentId);

      return originActor(task.origin, agent === undefined ? undefined : originAgentOf(agent));
    },
    [agentRows],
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
