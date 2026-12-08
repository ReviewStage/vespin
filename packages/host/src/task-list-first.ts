import type { FirstWindow, RowCollection } from "@repo/sync";
import { createLiveQueryCollection, IR, type LoadSubsetOptions } from "@tanstack/db";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

const FIRST_TASKS = 50;

const FIRST_AGENTS = 100;

function within(field: string, values: readonly string[]): IR.BasicExpression<boolean> {
  return new IR.Func("in", [new IR.PropRef([field]), new IR.Value([...values])]);
}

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

export function keyedRows(keys: readonly string[]): LoadSubsetOptions {
  return { where: within("id", keys) };
}

export function firstPlans(held: readonly string[]): LoadSubsetOptions {
  return { where: within("id", held.slice(0, FIRST_TASKS)) };
}

export function firstAgents(
  taskIds: readonly string[],
  held: readonly string[],
): LoadSubsetOptions {
  return {
    where: new IR.Func("or", [
      within("taskId", taskIds),
      within("id", held.slice(0, FIRST_AGENTS)),
    ]),
  };
}
