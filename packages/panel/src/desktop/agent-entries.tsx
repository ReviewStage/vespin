import type { AgentSummary } from "@repo/features/agent-wire";
import type { EditReader } from "@repo/ui/actor-model";
import { agentTab, sameTab } from "@repo/ui/tab-strip-model";
import { agentSummaryEnd } from "../tasks/agent-menu-row.js";
import { agentName } from "../tasks/agent-model.js";
import { agentCardReading } from "../tasks/agent-ref.js";
import { AgentTabCard } from "../tasks/agent-tab-card.js";
import { TAB_KIND, tabLook } from "../tasks/tab-look.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { MainTabsControl } from "../tasks/use-main-tabs.js";
import type { AddEntry, HeldTranscripts } from "./strip-tabs.js";

export const AGENTS_SECTION = "Agents";

export function agentEntries(
  main: Pick<MainTabsControl, "tab" | "onChoose">,
  agents: AgentsControl,
  directory: EditReader,
  held?: HeldTranscripts,
  listed: readonly AgentSummary[] = agents.agents ?? [],
): AddEntry[] {
  return listed.map((agent) => {
    const label = agentName(agent, agents.models);
    const chosen = main.tab !== undefined && sameTab(agentTab(agent.id), main.tab);

    return {
      row: {
        id: agent.id,
        ...tabLook({ kind: TAB_KIND.AGENT, name: label, agent }),
        section: AGENTS_SECTION,
        replayMasked: true,
      },
      endMark: agentSummaryEnd(agent, directory),
      card:
        held === undefined ? undefined : (
          <AgentTabCard
            name={label}
            models={agents.models ?? []}
            read={agentCardReading(agent, label, held, chosen, agents)}
          />
        ),
      onPick: () => main.onChoose(agentTab(agent.id)),
      agent,
    };
  });
}
