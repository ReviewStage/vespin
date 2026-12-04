import { teammateStarter } from "@repo/features/agent-starter";
import { offersStop, turnUnderWay } from "@repo/features/agent-status";
import {
  AGENT_STATUS,
  type AgentStatus,
  type AgentSummary,
  type AgentSwitchReach,
} from "@repo/features/agent-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import type { Actor } from "@repo/ui/actor-model";
import { type ReactNode, useCallback, useMemo } from "react";
import { usePerson } from "../member-directory.js";
import { STEADY_DOORS, useSteadyDoors } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import { type AgentModeControl, useAgentPermissionMode } from "./agent-approvals.js";
import { ForwardChip } from "./agent-forward.js";
import { modelsRunOn } from "./agent-model.js";
import { AgentPlace } from "./agent-place.js";
import type { AgentServersControl } from "./agent-servers.js";
import { type AgentModelControl, useAgentModel } from "./use-agent-model.js";
import { useAgentServers } from "./use-agent-servers.js";
import type { AgentsControl } from "./use-agents.js";

export interface AgentBox {
  readonly agentId: string;
  readonly status: AgentStatus;
  readonly stoppable: boolean;
  readonly steers: boolean;
  readonly model: AgentModelControl | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly modelsFailed: boolean;
  readonly readModels: () => void;
  readonly owner: Actor | undefined;
  readonly servers: AgentServersControl | undefined;
  readonly mode: AgentModeControl | undefined;
  readonly onClear: (() => Promise<boolean>) | undefined;
  readonly approvalsWaiting: number;
  readonly tools: (narrow: boolean) => ReactNode;
  readonly place: (narrow: boolean) => ReactNode;
}

const NO_TOOLS = (): null => null;

export function threadReplyBox(box: AgentBox): AgentBox {
  return {
    ...box,
    stoppable: false,
    model: undefined,
    mode: undefined,
    onClear: undefined,
    servers: undefined,
    tools: NO_TOOLS,
  };
}

export function useAgentBox(input: {
  agentId: string;
  agent: AgentSummary | undefined;
  agents: AgentsControl;
  goalRuns?: boolean | undefined;
  reach?: AgentSwitchReach | undefined;
}): AgentBox {
  const { agentId, agent, agents, goalRuns, reach } = input;

  const starter = usePerson(agent?.startedBy);
  const teammate = teammateStarter(agent?.startedBy, agents.me) !== undefined;
  const owner = teammate ? starter : undefined;
  const deviceId = agent?.mac?.deviceId;
  const device = agents.macs?.find((each) => each.deviceId === deviceId);
  const workspaceId = useTaskListRow(useTaskListCollections().agents, agentId)?.workspaceId;
  const switchOn = useWorkspaceExperiment(workspaceId, EXPERIMENT.HARNESS_SWITCH);
<<<<<<< HEAD
=======
  const own = agents.me !== undefined && agent?.startedBy?.userId === agents.me;
>>>>>>> feat/start-agent-on-teammate-mac
  const permissionMode = agent?.permissionMode;

  // Note that the switch offers what its starter's keys and Mac reach, as the transcript reads them, whoever reads it.
  const switchReach = useMemo(
    () =>
      switchOn && goalRuns === false && reach !== undefined
        ? { permissionMode, macProviders: reach.macProviders, paidProviders: reach.paidProviders }
        : undefined,
    [switchOn, goalRuns, reach, permissionMode],
  );

  const model = useSteadyDoors(
    useAgentModel({ agent, choose: agents.onChoose, switchReach }),
    STEADY_DOORS.OWN_FUNCTIONS,
  );

  const mode = useAgentPermissionMode({ agent, write: agents.onPermissionMode });

  const servers = useSteadyDoors(
    useAgentServers({
      agent: agent ?? { id: agentId },
      workspaceId,
      write: agents.onSwitchServers,
      onOpenSettings: agents.onOpenIntegrations,
    }),
    STEADY_DOORS.OWN_FUNCTIONS,
  );

  const geminiOn = useWorkspaceExperiment(workspaceId, EXPERIMENT.GEMINI);

  const models = useMemo(
    () => modelsRunOn(agents.models, device, geminiOn),
    [agents.models, device, geminiOn],
  );

  const tools = useCallback(
    (narrow: boolean) =>
      agent === undefined ? null : (
        <>
          <AgentPlace agent={agent} narrow={narrow} />
          <ForwardChip agent={agent} />
        </>
      ),
    [agent],
  );

  const drawPlace = useCallback(
    (narrow: boolean) =>
      agent === undefined ? null : <AgentPlace agent={agent} narrow={narrow} />,
    [agent],
  );

  const runtime = agent?.runtime;
  const { onClear: clear } = agents;

  const onClear = useMemo(
    () => (runtime === undefined || teammate ? undefined : () => clear(agentId)),
    [runtime, teammate, clear, agentId],
  );

  const status = agent?.status ?? AGENT_STATUS.COMPLETED;
  const stoppable = agent !== undefined && offersStop(agent);
  const steers = agent !== undefined && turnUnderWay(agent);
  const approvalsWaiting = agent?.pendingApprovals?.length ?? 0;
  const shownServers = teammate ? undefined : servers;

  return useMemo(
    () => ({
      agentId,
      status,
      stoppable,
      steers,
      model,
      models,
      modelsFailed: agents.modelsFailed,
      readModels: agents.readModels,
      owner,
      servers: shownServers,
      mode,
      onClear,
      approvalsWaiting,
      tools,
      place: drawPlace,
    }),
    [
      agentId,
      status,
      stoppable,
      steers,
      model,
      models,
      agents.modelsFailed,
      agents.readModels,
      owner,
      shownServers,
      mode,
      onClear,
      approvalsWaiting,
      tools,
      drawPlace,
    ],
  );
}
