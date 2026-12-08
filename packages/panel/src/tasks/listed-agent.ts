import type { AgentSummary } from "@repo/features/agent-wire";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { AGENTS_LISTED, appStateQuery, selectAgentsListed } from "../use-app-state.js";

export const UNLISTED = {
  READING: "reading",
  ABSENT: "absent",
} as const;

type Listed = AgentSummary | (typeof UNLISTED)[keyof typeof UNLISTED];

export function agentOf(listed: Listed): AgentSummary | undefined {
  return Predicate.isString(listed) ? undefined : listed;
}

export function useListedAgent(agentId: string): Listed {
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);
  const listed = useQuery({ ...appStateQuery, select: selectAgentsListed }).data;
  const pending = useAgentPending(agentId);

  if (agent !== undefined) return agent;

  return listed === undefined || listed === AGENTS_LISTED.READING || pending
    ? UNLISTED.READING
    : UNLISTED.ABSENT;
}
