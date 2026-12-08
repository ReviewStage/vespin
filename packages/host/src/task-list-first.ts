import type { FirstWindow, RowCollection } from "@repo/sync";
import { createLiveQueryCollection, inArray, or } from "@tanstack/db";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

const FIRST_TASKS = 50;

const FIRST_AGENTS = 100;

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
  rows: RowCollection<PlanRow, string>,
  held: readonly string[],
): FirstWindow {
  return createLiveQueryCollection({
    query: (q) =>
      q.from({ plan: rows }).where(({ plan }) => inArray(plan.id, held.slice(0, FIRST_TASKS))),
    startSync: true,
  });
}

export function firstAgents(
  rows: RowCollection<AgentRow, string>,
  taskIds: readonly string[],
  held: readonly string[],
): FirstWindow {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ agent: rows })
        .where(({ agent }) =>
          or(inArray(agent.taskId, [...taskIds]), inArray(agent.id, held.slice(0, FIRST_AGENTS))),
        ),
    startSync: true,
  });
}
