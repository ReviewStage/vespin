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
  MENU_CHIP_LOOK,
  MenuChip,
  ModelChoicePopover,
  ModelChoiceSheet,
  type ModelChoices,
  PERMISSION_MODE_GLYPH,
  runsOnGlyph,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { useDevicePlatform } from "../tasks/use-start.js";
import { type AgentMode, useAgentMode } from "./use-agent-mode.js";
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

function AgentModelChip({
  pick,
  onOpen,
}: {
  readonly pick: AgentModelPick;
  readonly onOpen: (() => void) | undefined;
}) {
  if (pick.model === undefined || onOpen === undefined) return null;

  const model =
    pick.models.find((option) => option.id === pick.model)?.label ?? modelLabel(pick.model);

  const harness = providerOf(pick.model);

  return (
    <MenuChip
      look={MENU_CHIP_LOOK.COMPOSER}
      label={model}
      {...(harness === undefined ? {} : { harness })}
      onOpen={onOpen}
      testId={MODEL_CHIP_ID}
    />
  );
}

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
    models: pick.models,
    model: pick.model,
    onModel: pick.pickModel,
    efforts: pick.efforts,
    effort: pick.effort,
    onEffort: pick.pickEffort,
    speed: pick.speed,
    note: pick.note,
    mode:
      mode === undefined
        ? undefined
        : {
            title: PERMISSION_MODE_WORDS.QUESTION,
            options: mode.modes.map((option) => ({
              ...option,
              symbol: PERMISSION_MODE_GLYPH[option.id],
            })),
            picked: mode.mode,
            onPick: (picked) => {
              const chosen = mode.modes.find((option) => option.id === picked);

              if (chosen !== undefined) mode.choose(chosen.id);
            },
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
  readonly modelLabel: string | undefined;
  readonly modelHarness: ModelProvider | undefined;
  readonly submenus: readonly BarMenu[];
  readonly ports: AgentPortsDock | undefined;
  readonly notes: readonly (string | undefined)[];
}

export function useAgentBox(id: string, agent: FollowedAgent | undefined): AgentBox {
  const mode = useAgentMode(id, agent);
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
  const chipped = pick.model !== undefined && openModels !== undefined;
  const chip = <AgentModelChip pick={pick} onOpen={openModels} />;
  const choices = agentModelChoices(pick, mode);

  const chosenModel =
    pick.model === undefined
      ? undefined
      : (pick.models.find((option) => option.id === pick.model)?.label ?? modelLabel(pick.model));

  return {
    trailing: !chipped ? undefined : pops ? (
      <ModelChoicePopover
        chip={chip}
        presented={shown}
        onDismiss={() => setShown(false)}
        {...choices}
      />
    ) : (
      chip
    ),
    sheet: pops ? null : (
      <ModelChoiceSheet presented={shown} onDismiss={() => setShown(false)} {...choices} />
    ),
    openModels,
    modelLabel: chosenModel,
    modelHarness: pick.model === undefined ? undefined : providerOf(pick.model),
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
