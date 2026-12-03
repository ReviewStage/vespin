import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { CatalogModel } from "@repo/features/models-wire";
import type { ACTOR_KIND, Actor } from "@repo/ui/actor-model";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentActor, agentName } from "./agent-model.js";
import { useOpenPlace } from "./use-open-link.js";

export interface StartingAgent {
  readonly actor: Extract<Actor, { kind: typeof ACTOR_KIND.AGENT }>;
  readonly onOpen: (() => void) | undefined;
}

export function useStartingAgent(
  agentId: string | undefined,
  models: readonly CatalogModel[],
): StartingAgent | undefined {
  const openPlace = useOpenPlace();

  const agent = useTaskListRow(useTaskListCollections().agents, agentId);

  if (agent === undefined) return undefined;

  const actor = {
    ...agentActor(agent, agentName(agent, models)),
    agentId: agent.id,
    ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
    ...(agent.face === undefined ? undefined : { face: agent.face }),
  };

  const onOpen =
    openPlace === undefined
      ? undefined
      : () =>
          openPlace({
            kind: LINK_DESTINATION.AGENT,
            ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
            agentId: agent.id,
          });

  return { actor, onOpen };
}
