/**
 * agent-box.tsx -- what a composer writing to a started agent reads off that agent, read in one place for every such composer: the agent's own page's and an Inbox thread's reply.
 *
 * The desktop's `@repo/panel` reads it once (`agent-box.tsx`'s
 * `useAgentBox`) so its agent tab's box and an Inbox thread's box stand
 * alike, and the phone does the same: the model chip before Send, whose
 * choices hold the model, its effort, Fast, and the permission mode, popping
 * over the chip in a regular window and rising as a sheet in a compact one;
 * the + menu's Machine ›, saying where the agent works and, where it is
 * offered `run_on_mac`, where its commands go, as the desktop's Machine chip
 * does, since the composer's pill holds the model chip alone, and its MCP
 * servers; and a cloud agent's Ports, which the page's dock stands as a
 * capsule, lit while a port is shared, as the panel's plug stands
 * (`agent-forward.tsx`). Note that a chip a later change gives an agent's composer
 * belongs here rather than at one screen's call, because each screen reading
 * the agent for itself is how the thread's composer fell behind the agent's.
 */

import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { modelLabel } from "@repo/features/model-label";
import { agentRunsOnWords, RUNS_ON_WORDS } from "@repo/features/task-agents-model";
import { MCP_SERVER_LABEL } from "@repo/features/words";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { PERMISSION_MODE_WORDS } from "@repo/settings";
import {
  type BarMenu,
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
import { type AgentServers, useAgentServers } from "./use-agent-servers.js";
import { type AgentCommandsPlace, useAgentCommandsPlace } from "./use-agent-tools.js";

/** The name a flow finds the composer's model chip by. */
const MODEL_CHIP_ID = "agent-model-chip";

/** What the + menu's Machine › heads its two groups with, as the panel's place popover ("Where this agent works") heads its Agent runs in row and its machines (`agent-place.tsx`, `agent-machines.tsx`). */
const PLACE_WORDS = {
  RUNS_IN: "Agent runs in",
  COMMANDS: "It can also run commands on",
} as const;

/** No servers to offer, held as one value so a menu with none reads the same each time. */
const NO_SUBMENUS: readonly BarMenu[] = [];

/**
 * The model chip at the end of the composer's row, as the desktop's stands
 * at its box's foot: the model's name in words alone, "Opus 5.5", with no
 * harness mark, as the desktop's chip stands, and no effort, since a
 * phone's row has no room for it, as Claude's and Cursor's chips name the
 * model alone; a press opens the model's choices,
 * where the model, its effort, Fast and the permission mode are chosen; none
 * before the agent's model is known.
 */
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

  return (
    <MenuChip look={MENU_CHIP_LOOK.COMPOSER} label={model} onOpen={onOpen} testId={MODEL_CHIP_ID} />
  );
}

/**
 * Where the agent works, as the desktop's Machine chip says it, as the +
 * menu's Machine ›, since the composer's pill holds the model chip alone:
 * first Agent runs in, the agent's own place, Cloud or its device's name led
 * by the panel's runs-on mark, checked, since an agent never moves from a
 * phone; then, where the agent is offered `run_on_mac`, It can also run
 * commands on, each machine its terminal commands and computer use may go
 * to, the default checked, a pick making another the default
 * (`useAgentCommandsPlace`). Note that the place leads the menu, since a
 * menu of Macs alone read as where the agent runs.
 */
function machineMenu(
  agent: Pick<FollowedAgent, "machine" | "mac">,
  platform: ReturnType<typeof useDevicePlatform>,
  commands: AgentCommandsPlace | undefined,
): BarMenu {
  const cloud = agent.machine !== AGENT_MACHINE.DEVICE;
  const symbol = runsOnGlyph({ cloud, platform });
  const place = agentRunsOnWords(agent) || RUNS_ON_WORDS.LABEL;

  const runsIn: BarMenuGroup = {
    title: PLACE_WORDS.RUNS_IN,
    choices: [{ label: place, symbol, on: true, onPress: () => undefined }],
    items: [],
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

/**
 * The agent's model choices, as the panel's model chip menu offers them:
 * each model its harness runs, led by the harness's mark; the model's
 * efforts and its speeds, where it takes them, which take effect from its next
 * step; and last its permission mode, each with its glyph and what it does,
 * where its harness takes one, which takes effect from its next turn.
 */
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

/**
 * The + menu's MCP servers ›, as the desktop composer's + offers them: each
 * server the agent is handed led by its provider's mark, checked while it is
 * on, a press switching it, once they are read and where any is connected;
 * none before the task list holds the agent, since a switch then changes
 * nothing.
 */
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

/** A cloud agent's listening ports, as the page's dock stands them: the port shared, if any, and the sheet of its ports a press opens. */
export interface AgentPortsDock {
  readonly shared: number | undefined;
  readonly onOpen: () => void;
}

/** What a composer writing to a started agent takes from that agent, handed to `Composer` and its + menu as it is. */
export interface AgentBox {
  /** What stands before Send on the agent's own page: the model chip, its choices popping over it in a regular window. */
  readonly trailing: ReactNode;
  /** The model's choices as a sheet, which a compact window raises from the chip; drawn by the screen beside its dock, since a sheet stands outside the bar. None where they pop over the chip. */
  readonly sheet: ReactNode;
  /** Opens the model's choices; none before the agent is read. */
  readonly openModels: (() => void) | undefined;
  /** The + menu's Machine › and MCP servers ›, after its Photos. */
  readonly submenus: readonly BarMenu[];
  /** A cloud agent's ports, for the page's dock; none for an agent on a device, which shares none. */
  readonly ports: AgentPortsDock | undefined;
  /** Why the last change of a server, the permission mode, or the model did not take, in that order, for the screen's newest note (`useNewestNote`). */
  readonly notes: readonly (string | undefined)[];
}

/**
 * What a composer writing to the agent `id` names reads off it, as the
 * desktop's `useAgentBox` reads it for both its boxes. `agent` is the agent
 * as the task list holds it, none where the list doesn't.
 */
export function useAgentBox(id: string, agent: FollowedAgent | undefined): AgentBox {
  const mode = useAgentMode(id);
  const pick = useAgentModelPick(id, agent);
  const servers = useAgentServers(id);
  const commands = useAgentCommandsPlace(id);
  const platform = useDevicePlatform(agent?.mac?.deviceId);
  const hasPorts = useAgentHasPorts(id);
  const shared = useAgentSharedPort(id);
  const router = useRouter();
  const [shown, setShown] = useState(false);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const openModels = agent === undefined ? undefined : () => setShown(true);
  // Note that a regular window's model choices pop over from the model chip rather than rising as a sheet; with no chip standing they keep the sheet.
  const pops = regular && openModels !== undefined && pick.model !== undefined;
  // Note that the composer is handed no chip while none draws, before the model is read or where it can't be changed, so at an accessibility size no empty line stands under the field where the chip's own would.
  const chipped = pick.model !== undefined && openModels !== undefined;
  const chip = <AgentModelChip pick={pick} onOpen={openModels} />;
  const choices = agentModelChoices(pick, mode);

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
    // Note that Machine › leads the servers once the agent is read, as the desktop's Machine chip leads its box's row.
    submenus:
      agent === undefined
        ? NO_SUBMENUS
        : [machineMenu(agent, platform, commands), ...serverMenus(servers, true)],
    ports: hasPorts
      ? {
          shared: shared?.port,
          onOpen: () => router.push({ pathname: "/agent-ports", params: { agent: id } }),
        }
      : undefined,
    notes: [servers.note, mode?.note, pick.note],
  };
}
