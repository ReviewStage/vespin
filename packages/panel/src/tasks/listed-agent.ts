import type { AgentSummary } from "@repo/features/agent-wire";

import { Predicate } from "effect";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { AGENTS_LISTED, selectAgentsListed, useAppStateSlice } from "../use-app-state.js";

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
  const listed = useAppStateSlice(selectAgentsListed);
  const pending = useAgentPending(agentId);

  if (agent !== undefined) return agent;

  return listed === undefined || listed === AGENTS_LISTED.READING || pending
    ? UNLISTED.READING
    : UNLISTED.ABSENT;
}
