import type { ListedAgent } from "@repo/features/agent-wire";
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import type { ListRowFold, ListRowNest, ListRowShortcut } from "@repo/ui";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { memo } from "react";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import type { AgentPullRequestLists } from "../tasks/use-agent-pull-request.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { MenuEntry } from "./action-menu.js";
import { AgentListRow, type AgentRowLook } from "./agent-list-row.js";
import type { ChosenRows } from "./tasks-selection.js";

const NO_PULL_REQUESTS: AgentPullRequestLists = new Map();

export const ManagerRow = memo(function ManagerRow({
  agent,
  agents,
  me,
  shown,
  more,
  current,
  chosen,
  place,
  nest,
  depth,
  fold,
  look,
  work,
  shortcut,
  onOpen,
}: {
  agent: ListedAgent;
  agents: AgentsControl;
  me: string | undefined;
  shown: boolean;
  more: boolean;
  current: boolean;
  chosen: ChosenRows | undefined;
  place?: VirtualRowPlace | undefined;
  nest?: ListRowNest | undefined;
  depth?: number | undefined;
  fold?: ListRowFold | undefined;
  look: AgentRowLook;
  work?: readonly MenuEntry[] | undefined;
  shortcut?: ListRowShortcut | undefined;
  onOpen: (agentId: string) => void;
}): React.JSX.Element {
  const at = agentLastMovedAt(agent);

  const subject = listedRowSubject(agent, at, {
    models: agents.models,
    me,
    pullRequests: NO_PULL_REQUESTS,
  });

  return (
    <AgentListRow
      agent={agent}
      agents={agents}
      shown={shown}
      subject={subject}
      at={at}
      card={<AgentCard subject={subject} models={agents.models} />}
      pullRequest={undefined}
      chosen={chosen}
      place={place}
      nest={nest}
      depth={depth}
      fold={fold}
      work={work}
      more={more}
      current={current}
      runsOn={false}
      look={look}
      shortcut={shortcut}
      onPress={() => onOpen(agent.id)}
      onOpenPullRequest={() => onOpen(agent.id)}
    />
  );
});
