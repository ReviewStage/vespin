import type { AgentPullRequest, ListedAgent } from "@repo/features/agent-wire";
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import type { ListRowFold, ListRowNest, ListRowShortcut } from "@repo/ui";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { memo } from "react";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { useManagerNameOf } from "../tasks/manager-name.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { AgentListRow, type AgentRowLook } from "./agent-list-row.js";
import type { ChosenRows } from "./tasks-selection.js";

const NO_PULL_REQUESTS: ReadonlyMap<string, AgentPullRequest> = new Map();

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
  shortcut?: ListRowShortcut | undefined;
  onOpen: (agentId: string) => void;
}): React.JSX.Element {
  const nameOf = useManagerNameOf();
  const at = agentLastMovedAt(agent);

  const subject = listedRowSubject(
    agent,
    at,
    { models: agents.models, me, pullRequests: NO_PULL_REQUESTS },
    nameOf,
  );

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
