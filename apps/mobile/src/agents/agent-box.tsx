import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { modelLabel, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { agentRunsOnWords, RUNS_ON_WORDS } from "@repo/features/task-agents-model";
import { MCP_SERVER_LABEL } from "@repo/features/words";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { PERMISSION_MODE_WORDS } from "@repo/settings";
import {
  type BarMenu,
  type BarMenuAction,
  type BarMenuGroup,
  CHOICE_MARK,
  GLYPH,
  MenuChip,
  ModelChoicePopover,
  ModelChoiceSheet,
  type ModelChoices,
  runsOnGlyph,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { useDevicePlatform } from "../tasks/use-start.js";
import { useSheetPlan } from "./model-plan.js";
import { type AgentMode, useComposerMode } from "./use-agent-mode.js";
import { type AgentModelPick, useAgentModelPick } from "./use-agent-model.js";
import { useAgentHasPorts, useAgentSharedPort } from "./use-agent-ports.js";
import { useAgentSandboxReset } from "./use-agent-sandbox-reset.js";
import { type AgentServers, useAgentServers } from "./use-agent-servers.js";
import { type AgentCommandsPlace, useAgentCommandsPlace } from "./use-agent-tools.js";

const MODEL_CHIP_ID = "agent-model-chip";

const PLACE_WORDS = {
  RUNS_IN: "Agent runs in",
  COMMANDS: "It can also run commands on",
} as const;

const NO_SUBMENUS: readonly BarMenu[] = [];

function machineMenu(
  agent: Pick<FollowedAgent, "machine" | "mac">,
  platform: ReturnType<typeof useDevicePlatform>,
  commands: AgentCommandsPlace | undefined,
  reset: BarMenuAction | undefined,
): BarMenu {
  const cloud = agent.machine !== AGENT_MACHINE.DEVICE;
  const symbol = runsOnGlyph({ cloud, platform });
  const place = agentRunsOnWords(agent) || RUNS_ON_WORDS.LABEL;

  const runsIn: BarMenuGroup = {
    title: PLACE_WORDS.RUNS_IN,
    choices: [{ label: place, symbol, on: true, onPress: () => undefined }],
    items: reset === undefined ? [] : [reset],
  };

  const machines: readonly BarMenuGroup[] =
    commands === undefined || commands.machines.length === 0
      ? []
      : [
          {
            title: PLACE_WORDS.COMMANDS,
            choices: commands.machines.map((machine) => ({
              label: machine.name,
              symbol: runsOnGlyph({ cloud: false, platform: machine.platform }),
              on: machine.id === commands.machine?.id,
              onPress: () => commands.choose(machine.id),
            })),
            items: [],
          },
        ];

  return {
    label: RUNS_ON_WORDS.LABEL,
    symbol,
    choices: [],
    actions: [],
    groups: [runsIn, ...machines],
  };
}

function agentModelChoices(pick: AgentModelPick, mode: AgentMode | undefined): ModelChoices {
  return {
    loading: pick.loading,
    models: pick.models,
    model: pick.model,
    onModel: pick.pickModel,
    efforts: pick.efforts,
    effort: pick.effort,
    onEffort: pick.pickEffort,
    speed: pick.speed,
    context: pick.context,
    note: pick.note,
    fallback: pick.fallback?.why,
    mode:
      mode === undefined
        ? undefined
        : {
            title: PERMISSION_MODE_WORDS.QUESTION,
            options: mode.modes,
            picked: mode.mode,
            onPick: mode.choose,
            footer: PERMISSION_MODE_WORDS.APPLIES,
            note: mode.note,
          },
  };
}

function serverMenus(servers: AgentServers, listed: boolean): readonly BarMenu[] {
  if (!listed || !servers.read || servers.servers.length === 0) return NO_SUBMENUS;

  return [
    {
      label: MCP_SERVER_LABEL.many,
      symbol: GLYPH.MCP_SERVER,
      choices: servers.servers.map((server) => ({
        label: server.name,
        mark: { kind: CHOICE_MARK.INTEGRATION, provider: server.provider },
        on: server.on,
        onPress: () => servers.toggle(server.connection, !server.on),
      })),
      actions: [],
    },
  ];
}

interface AgentPortsDock {
  readonly shared: number | undefined;
  readonly onOpen: () => void;
}

export interface AgentBox {
  readonly trailing: ReactNode;
  readonly sheet: ReactNode;
  readonly openModels: (() => void) | undefined;
  readonly modelsShown: boolean;
  readonly modelLabel: string | undefined;
  readonly modelHarness: ModelProvider | undefined;
  readonly submenus: readonly BarMenu[];
  readonly ports: AgentPortsDock | undefined;
  readonly notes: readonly (string | undefined)[];
}

export function useAgentBox(id: string, agent: FollowedAgent | undefined): AgentBox {
  const mode = useComposerMode(id, agent);
  const pick = useAgentModelPick(id, agent);
  const servers = useAgentServers(id, agent);
  const commands = useAgentCommandsPlace(id);
  const reset = useAgentSandboxReset(id, agent);
  const platform = useDevicePlatform(agent?.mac?.deviceId);
  const hasPorts = useAgentHasPorts(id);
  const shared = useAgentSharedPort(id);
  const router = useRouter();
  const [shown, setShown] = useState(false);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const openModels = agent === undefined ? undefined : () => setShown(true);
  const pops = regular && openModels !== undefined && pick.model !== undefined;

  const shownModel =
    pick.model === undefined
      ? undefined
      : (pick.fallback?.label ??
        pick.models.find((option) => option.id === pick.model)?.label ??
        modelLabel(pick.model));

  const harness = pick.model === undefined ? undefined : providerOf(pick.model);

  const chip =
    shownModel === undefined || openModels === undefined ? undefined : (
      <MenuChip
        label={shownModel}
        harness={harness}
        fallback={pick.fallback?.why}
        onOpen={openModels}
        testId={MODEL_CHIP_ID}
      />
    );

  const dismiss = () => setShown(false);

  const { onDismissed, ...plan } = useSheetPlan({
    paying: pick.paying,
    models: pick.models,
    shown,
    pops,
    dismiss,
  });

  const choices = { ...agentModelChoices(pick, mode), ...plan };

  return {
    trailing:
      pops && chip !== undefined ? (
        <ModelChoicePopover chip={chip} presented={shown} onDismiss={dismiss} {...choices} />
      ) : (
        chip
      ),
    sheet: pops ? null : (
      <ModelChoiceSheet
        presented={shown}
        onDismiss={dismiss}
        onDismissed={onDismissed}
        {...choices}
      />
    ),
    openModels,
    modelsShown: shown,
    modelLabel: shownModel,
    modelHarness: harness,
    submenus:
      agent === undefined
        ? NO_SUBMENUS
        : [machineMenu(agent, platform, commands, reset), ...serverMenus(servers, true)],
    ports: hasPorts
      ? {
          shared: shared?.port,
          onOpen: () => router.push({ pathname: "/agent-ports", params: { agent: id } }),
        }
      : undefined,
    notes: [servers.note, mode?.note, pick.note],
  };
}
