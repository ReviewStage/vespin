import type { AgentSummary, ListedAgent } from "@repo/features/agent-wire";
import { selectAgentPinned } from "@repo/host/app-state-reads";
import { useMemo } from "react";
import type { ShortcutSubject } from "../shortcut-target.js";
import { useAgentPinWrite } from "../tasks/use-pin-writes.js";
import { selectSignedIn, useAppStateSlice } from "../use-app-state.js";
import type { MenuEntry } from "./action-menu.js";
import {
  type AgentActions,
  type AgentDoors,
  agentRowMenuGroups,
  pinEntries,
  placeable,
  rowDoors,
} from "./agent-actions.js";
import { moveToSectionEntry, type SectionDialogs, useSectionDialogs } from "./section-dialogs.js";

type PlacedAgent = AgentSummary & Partial<Pick<ListedAgent, "workspaceId">>;

export interface AgentRowMenu {
  readonly groups: (
    subject: ShortcutSubject,
    over?: Pick<AgentDoors, "onCopy" | "onOpenTerminal" | "onSettings">,
  ) => MenuEntry[][];
  readonly onTogglePin: (() => void) | undefined;
  readonly dialog: React.JSX.Element;
}

function sectionEntry(
  agent: PlacedAgent,
  pinned: boolean,
  sections: { readonly dialogs: SectionDialogs; readonly name: string },
): MenuEntry | undefined {
  const { workspaceId } = agent;

  if (workspaceId === undefined || !placeable(agent) || pinned) return undefined;

  return moveToSectionEntry({ agentId: agent.id }, workspaceId, sections.dialogs, sections.name);
}

export function useAgentRowMenu(
  agent: PlacedAgent,
  actions: Pick<AgentActions, "doors">,
  { name, shown }: { readonly name: string; readonly shown: boolean },
): AgentRowMenu {
  const selectPinned = useMemo(() => selectAgentPinned(agent.id), [agent.id]);
  const pinned = useAppStateSlice(selectPinned) === true;
  const onPin = useAgentPinWrite();
  const signedIn = useAppStateSlice(selectSignedIn) !== undefined;
  const dialogs = useSectionDialogs({ signedIn }, shown);

  return {
    groups: (subject, over) =>
      agentRowMenuGroups(
        { ...rowDoors(actions.doors), ...over },
        {
          subject,
          pin: pinEntries(agent, pinned, onPin, subject),
          section: sectionEntry(agent, pinned, { dialogs, name }),
        },
      ),
    onTogglePin: placeable(agent) ? () => onPin(agent.id, !pinned) : undefined,
    dialog: dialogs.dialog,
  };
}
