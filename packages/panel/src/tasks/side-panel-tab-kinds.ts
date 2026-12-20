import { CommentsIcon, DocumentIcon } from "@repo/ui";
import { InboxIcon } from "@repo/ui/icons";
import { STRIP_TAB_KIND, type SubagentStripTab, TAB_WORDS } from "@repo/ui/tab-strip-model";
import { type FixedSidePanelTab, SIDE_PANEL_TAB, SIDE_PANEL_TABS } from "./task-tab-model.js";
import type { ChangesKindTab, DrawnTabs } from "./use-side-panel.js";

interface SidePanelTabKind {
  label: string;
  icon: React.ComponentType;
}

export const SIDE_PANEL_TAB_KIND = {
  [SIDE_PANEL_TAB.DESCRIPTION]: { label: "Description", icon: DocumentIcon },
  [SIDE_PANEL_TAB.INBOX]: { label: TAB_WORDS.INBOX, icon: InboxIcon },
  [SIDE_PANEL_TAB.COMMENTS]: { label: "Comments", icon: CommentsIcon },
} as const satisfies Record<FixedSidePanelTab, SidePanelTabKind>;

export const RETIRED_KINDS: readonly FixedSidePanelTab[] = [
  SIDE_PANEL_TAB.INBOX,
  SIDE_PANEL_TAB.COMMENTS,
];

export const DRAWN_KINDS: readonly FixedSidePanelTab[] = SIDE_PANEL_TABS.filter(
  (kind) => kind !== SIDE_PANEL_TAB.DESCRIPTION && !RETIRED_KINDS.includes(kind),
);

export function drawsSubagent(
  tab: SubagentStripTab,
  drawn: Pick<DrawnTabs, "agents" | "subagents">,
): boolean {
  if (tab.delegation === undefined) return drawn.subagents.includes(tab.subagent);

  return drawn.agents === undefined || drawn.agents.includes(tab.delegation.agent);
}

export function drawsChanges(
  tab: ChangesKindTab,
  drawn: Pick<DrawnTabs, "taskAgents" | "heldAgents">,
): boolean {
  if (tab.kind === STRIP_TAB_KIND.CHANGES) return true;
  const held = drawn.heldAgents ?? drawn.taskAgents;

  return held === undefined || held.includes(tab.turnChanges);
}
