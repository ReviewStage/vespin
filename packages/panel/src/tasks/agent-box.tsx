import { teammateStarter } from "@repo/features/agent-starter";
import { offersStop, turnUnderWay } from "@repo/features/agent-status";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentRuntime,
  type AgentStatus,
  type AgentSummary,
  type AgentSwitchReach,
} from "@repo/features/agent-wire";
import { providerOf } from "@repo/features/model-label";
import type { CatalogModel, ModelProvider } from "@repo/features/models-wire";
import { type ReactNode, useCallback, useMemo, useRef } from "react";
import type { Actor } from "../actor-model.js";
import type { MenuEntry } from "../desktop/action-menu.js";
import { usePerson } from "../member-directory.js";
import { usePhoneRoom } from "../stage-room.js";
import { STEADY_DOORS, useSteadyDoors } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { type AgentModeControl, useAgentPermissionMode } from "./agent-approvals.js";
import { ForwardChip, usePortsMenuEntry } from "./agent-forward.js";
import { modelsRunOn } from "./agent-model.js";
import { AgentPlace, placeMenuPanel } from "./agent-place.js";
import { AgentSandboxResetDialog, type SandboxResetDoor } from "./agent-sandbox-reset.js";
import type { AgentServersControl } from "./agent-servers.js";
import { type AgentModelControl, useAgentModel } from "./use-agent-model.js";
import { useAgentServers } from "./use-agent-servers.js";
import type { AgentsControl } from "./use-agents.js";

export interface AgentSpender {
  readonly provider: ModelProvider | undefined;
  readonly runtime: AgentRuntime | undefined;
  readonly manager: boolean;
}

export interface AgentBox {
  readonly agentId: string;
  readonly status: AgentStatus;
  readonly stoppable: boolean;
  readonly steers: boolean;
  readonly spender: AgentSpender | undefined;
  readonly model: AgentModelControl | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly modelsFailed: boolean;
  readonly readModels: () => void;
  readonly owner: Actor | undefined;
  readonly servers: AgentServersControl | undefined;
  readonly mode: AgentModeControl | undefined;
  readonly managerMode: AgentModeControl | undefined;
  readonly onClear: (() => Promise<boolean>) | undefined;
  readonly approvalsWaiting: number;
  readonly tools: (narrow: boolean) => ReactNode;
  readonly toolRows: readonly MenuEntry[];
  readonly place: (narrow: boolean) => ReactNode;
}

const NO_TOOLS = (): null => null;

const NO_TOOL_ROWS: readonly MenuEntry[] = [];

export function threadReplyBox(box: AgentBox): AgentBox {
  return {
    ...box,
    stoppable: false,
    model: undefined,
    mode: undefined,
    managerMode: undefined,
    onClear: undefined,
    servers: undefined,
    tools: NO_TOOLS,
    toolRows: NO_TOOL_ROWS,
  };
}

export function useAgentOwner(
  agent: Pick<AgentSummary, "startedBy"> | undefined,
  me: string | undefined,
): Actor | undefined {
  const starter = usePerson(agent?.startedBy);

  return teammateStarter(agent?.startedBy, me) === undefined ? undefined : starter;
}

export function useAgentBox(input: {
  agentId: string;
  agent: AgentSummary | undefined;
  agents: AgentsControl;
  goalRuns?: boolean | undefined;
  reach?: AgentSwitchReach | undefined;
}): AgentBox {
  const { agentId, agent, agents, goalRuns, reach } = input;

  const teammate = teammateStarter(agent?.startedBy, agents.me) !== undefined;
  const owner = useAgentOwner(agent, agents.me);
  const deviceId = agent?.mac?.deviceId;
  const device = agents.macs?.find((each) => each.deviceId === deviceId);
  const workspaceId = useTaskListRow(useTaskListCollections().agents, agentId)?.workspaceId;
  const own = agents.me !== undefined && agent?.startedBy?.userId === agents.me;
  const permissionMode = agent?.permissionMode;

  const switchReach = useMemo(
    () =>
      goalRuns === false && reach !== undefined
        ? { permissionMode, macProviders: reach.macProviders, paidProviders: reach.paidProviders }
        : undefined,
    [goalRuns, reach, permissionMode],
  );

  const model = useSteadyDoors(
    useAgentModel({ agent, choose: agents.onChoose, switchReach }),
    STEADY_DOORS.OWN_FUNCTIONS,
  );

  const manager = agent?.kind === AGENT_KIND.MANAGER;
  const modelId = model?.choice.model;
  const modelRuntime = model?.runtime;

  const spender = useMemo(
    () =>
      modelId === undefined
        ? undefined
        : { provider: providerOf(modelId), runtime: modelRuntime, manager },
    [modelId, modelRuntime, manager],
  );

  const permissions = useAgentPermissionMode({ agent, write: agents.onPermissionMode });
  const mode = manager ? undefined : permissions;
  const managerMode = manager ? permissions : undefined;

  const servers = useSteadyDoors(
    useAgentServers({
      agent: agent ?? { id: agentId },
      workspaceId,
      write: agents.onSwitchServers,
      onOpenSettings: agents.onOpenIntegrations,
    }),
    STEADY_DOORS.OWN_FUNCTIONS,
  );

  const models = useMemo(() => modelsRunOn(agents.models, device), [agents.models, device]);

  const phone = usePhoneRoom();
  const resetDoor = useRef<SandboxResetDoor>(null);

  const tools = useCallback(
    (narrow: boolean) =>
      agent === undefined ? null : phone ? (
        <AgentSandboxResetDialog agentId={agent.id} door={resetDoor} />
      ) : (
        <>
          <AgentPlace agent={agent} narrow={narrow} />
          <ForwardChip agent={agent} own={own} />
        </>
      ),
    [agent, own, phone],
  );

  const ports = usePortsMenuEntry(phone ? agent : undefined, own);

  const toolRows = useMemo(
    () =>
      phone && agent !== undefined
        ? [placeMenuPanel(agent, resetDoor), ports].filter((row) => row !== undefined)
        : NO_TOOL_ROWS,
    [phone, agent, ports],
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
      spender,
      model,
      models,
      modelsFailed: agents.modelsFailed,
      readModels: agents.readModels,
      owner,
      servers: shownServers,
      mode,
      managerMode,
      onClear,
      approvalsWaiting,
      tools,
      toolRows,
      place: drawPlace,
    }),
    [
      agentId,
      status,
      stoppable,
      steers,
      spender,
      model,
      models,
      agents.modelsFailed,
      agents.readModels,
      owner,
      shownServers,
      mode,
      managerMode,
      onClear,
      approvalsWaiting,
      tools,
      toolRows,
      drawPlace,
    ],
  );
}
