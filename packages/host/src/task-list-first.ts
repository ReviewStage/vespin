import type { FirstWindow, RowCollection } from "@repo/sync";
import { createLiveQueryCollection, gt, inArray } from "@tanstack/db";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

const FIRST_TASKS = 50;

const FIRST_AGENTS = 100;

interface LiveWindow {
  readonly preload: () => Promise<void>;
  readonly cleanup: () => Promise<void>;
  readonly toArray: readonly object[];
}

function together(windows: readonly LiveWindow[]): FirstWindow {
  return {
    preload: async () => {
      await Promise.all(windows.map((window) => window.preload()));
    },
    cleanup: async () => {
      await Promise.all(windows.map((window) => window.cleanup()));
    },
    get toArray() {
      return windows.flatMap((window) => window.toArray);
    },
  };
}

export function newestPlans(rows: RowCollection<PlanRow, string>): FirstWindow {
  const newest = createLiveQueryCollection({
    query: (q) =>
      q
        .from({ plan: rows })
        .orderBy(({ plan }) => plan.updatedAt, "desc")
        .limit(FIRST_TASKS),
    startSync: true,
  });

  const pinned = createLiveQueryCollection({
    query: (q) => q.from({ plan: rows }).where(({ plan }) => gt(plan.pinnedAt, 0)),
    startSync: true,
  });

  return together([newest, pinned]);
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

export function agentsOfTasks(
  rows: RowCollection<AgentRow, string>,
  taskIds: readonly string[],
): FirstWindow {
  return createLiveQueryCollection({
    query: (q) => q.from({ agent: rows }).where(({ agent }) => inArray(agent.taskId, [...taskIds])),
    startSync: true,
  });
}
