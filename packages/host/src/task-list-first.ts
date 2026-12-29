import type { FirstWindow, RowCollection } from "@repo/sync";
import { createLiveQueryCollection } from "@tanstack/db";
import { heldApart } from "./task-list-archived.js";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

export const FIRST_TASKS = 24;

const FIRST_AGENTS = 48;

export function newestPlans(rows: RowCollection<PlanRow, string>): FirstWindow {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ plan: rows })
        .orderBy(({ plan }) => plan.updatedAt, "desc")
        .limit(FIRST_TASKS),
    startSync: true,
  });
}

export function newestAgents(rows: RowCollection<AgentRow, string>): FirstWindow {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ agent: rows })
        .orderBy(({ agent }) => agent.createdAt, "desc")
        .limit(FIRST_AGENTS),
    startSync: true,
  });
}

export function firstPlans(
  held: readonly string[],
  agents: readonly AgentRow[],
): readonly string[] {
  return [
    ...held.slice(0, FIRST_TASKS),
    ...agents.flatMap((agent) => (agent.taskId === null ? [] : [agent.taskId])),
  ];
}

export function leadingAgent(agent: AgentRow): boolean {
  return agent.pinnedAt !== null || !heldApart(agent);
}
