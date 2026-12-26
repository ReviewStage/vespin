import type { AgentSummary } from "@repo/features/agent-wire";
import { inArray, useLiveQuery } from "@tanstack/react-db";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import type { AgentPullRequestLists } from "./use-agent-pull-request.js";
import type { AgentsControl } from "./use-agents.js";

function listsAgent(agents: AgentsControl, agentId: string): boolean {
  const among = (list: readonly AgentSummary[] | undefined) =>
    list?.some((each) => each.id === agentId) === true;

  return among(agents.agents) || among(agents.archived);
}

function useNamedRows(named: readonly string[]): {
  readonly listedAgents: ReadonlyMap<string, AgentSummary>;
  readonly listedPullRequests: AgentPullRequestLists;
} {
  const { agents, agentPullRequests } = useTaskListCollections();

  const { data: agentRows } = useLiveQuery((q) =>
    q.from({ agent: agents }).where(({ agent }) => inArray(agent.id, [...named])),
  );

  const { data: pullRequestRows } = useLiveQuery((q) =>
    q
      .from({ listed: agentPullRequests })
      .where(({ listed }) => inArray(listed.agentId, [...named])),
  );

  return useMemo(
    () => ({
      listedAgents: new Map(agentRows.map((agent) => [agent.id, agent])),
      listedPullRequests: new Map(
        pullRequestRows.map((listed) => [listed.agentId, listed.pullRequests]),
      ),
    }),
    [agentRows, pullRequestRows],
  );
}

export function useAgentsElsewhere(
  agents: AgentsControl,
  named: readonly string[],
): (agentId: string) => AgentsControl {
  const { listedAgents, listedPullRequests } = useNamedRows(named);
  const [rows, setRows] = useState<ReadonlyMap<string, AgentSummary>>(() => new Map());
  const asked = useRef(new Set<string>());

  const unread = named.filter(
    (agentId) =>
      !listsAgent(agents, agentId) && !listedAgents.has(agentId) && !asked.current.has(agentId),
  );

  const { readAgent } = agents;
  useEffect(() => {
    for (const agentId of unread) {
      if (asked.current.has(agentId)) continue;
      asked.current.add(agentId);
      readAgent(agentId).then(
        (row) =>
          row === undefined ? undefined : setRows((was) => new Map([...was, [agentId, row]])),
        () => undefined,
      );
    }
  });

  return useMemo(() => {
    const byAgent = new Map<string, AgentsControl>();

    return (agentId) => {
      if (listsAgent(agents, agentId)) return agents;
      const known = byAgent.get(agentId);

      if (known !== undefined) return known;
      const row = listedAgents.get(agentId) ?? rows.get(agentId);
      const pullRequests = listedPullRequests.get(agentId);

      const control: AgentsControl = {
        ...agents,
        agents: row === undefined ? agents.agents : [...(agents.agents ?? []), row],
        pullRequests:
          pullRequests === undefined
            ? agents.pullRequests
            : new Map([...agents.pullRequests, [agentId, pullRequests]]),
      };

      byAgent.set(agentId, control);

      return control;
    };
  }, [agents, rows, listedAgents, listedPullRequests]);
}
