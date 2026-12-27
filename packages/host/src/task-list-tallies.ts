import { type AgentsTally, agentsTallyOf, pullRequestLinesOf } from "@repo/features/task-list-live";
import type { TaskPullRequests } from "@repo/features/task-wire";
import { deepEquals } from "@tanstack/db";
import type { AgentRow, PastGrace } from "./task-list-rows.js";

interface PlanDerived {
  readonly tally: AgentsTally;
  readonly listing: TaskPullRequests | undefined;
}

export interface PlanTallies {
  readonly drawn: (
    keys: readonly string[],
    rowOf: (key: string) => AgentRow | undefined,
  ) => readonly string[];
  readonly graced: (moved: Iterable<PastGrace>) => void;
  readonly holds: (taskId: string) => boolean;
  readonly tallyOf: (taskId: string) => AgentsTally | undefined;
  readonly moved: () => number;
  readonly taskPullRequests: () => readonly TaskPullRequests[];
}

export function planTallies(pastGraceOf: (agentId: string) => PastGrace | undefined): PlanTallies {
  const rowsOf = new Map<string, Map<string, AgentRow>>();
  const planOf = new Map<string, string>();
  const derived = new Map<string, PlanDerived>();
  const stale = new Set<string>();
  let tallyMoved = 0;
  let linesMoved = 0;
  let listed: { readonly at: number; readonly list: readonly TaskPullRequests[] } | undefined;

  const letGo = (id: string): string | undefined => {
    const was = planOf.get(id);

    if (was === undefined) return undefined;
    const rows = rowsOf.get(was);
    rows?.delete(id);
    planOf.delete(id);
    stale.add(was);

    if (rows?.size !== 0) return undefined;
    rowsOf.delete(was);

    return was;
  };

  const deriveAgain = (taskId: string) => {
    const rows = [...(rowsOf.get(taskId)?.values() ?? [])];
    const was = derived.get(taskId);

    if (rows.length === 0) {
      if (was === undefined) return;
      derived.delete(taskId);
      tallyMoved += 1;
      linesMoved += was.listing === undefined ? 0 : 1;

      return;
    }

    const pullRequests = pullRequestLinesOf(rows);
    const agents = rows.map((row) => ({ row, pastGrace: pastGraceOf(row.id)?.taskId === taskId }));
    const tally = agentsTallyOf(agents, pullRequests.length);

    const listing: TaskPullRequests | undefined =
      pullRequests.length === 0 ? undefined : { taskId, pullRequests };

    const keptTally = was !== undefined && deepEquals(was.tally, tally) ? was.tally : tally;

    const keptListing =
      was !== undefined && deepEquals(was.listing, listing) ? was.listing : listing;

    if (keptTally === was?.tally && keptListing === was.listing) return;
    derived.set(taskId, { tally: keptTally, listing: keptListing });
    tallyMoved += keptTally === was?.tally ? 0 : 1;
    linesMoved += keptListing === was?.listing ? 0 : 1;
  };

  const settle = () => {
    for (const taskId of stale) deriveAgain(taskId);
    stale.clear();
  };

  const drawn = (
    keys: readonly string[],
    rowOf: (key: string) => AgentRow | undefined,
  ): readonly string[] => {
    const turned = new Set<string>();

    for (const key of keys) {
      const row = rowOf(key);
      const taskId = row?.taskId ?? undefined;
      const was = planOf.get(key);

      if (row !== undefined && taskId !== undefined && was === taskId) {
        if (rowsOf.get(taskId)?.get(key) === row) continue;
        rowsOf.get(taskId)?.set(key, row);
        stale.add(taskId);
        continue;
      }

      const emptied = letGo(key);

      if (emptied !== undefined) turned.add(emptied);

      if (row === undefined || taskId === undefined) continue;
      const rows = rowsOf.get(taskId);

      if (rows === undefined) {
        rowsOf.set(taskId, new Map([[key, row]]));
        turned.add(taskId);
      } else rows.set(key, row);

      planOf.set(key, taskId);
      stale.add(taskId);
    }

    return [...turned];
  };

  const graced = (moved: Iterable<PastGrace>) => {
    for (const { taskId } of moved) if (taskId !== null) stale.add(taskId);
  };

  const tallyOf = (taskId: string): AgentsTally | undefined => {
    if (stale.delete(taskId)) deriveAgain(taskId);

    return derived.get(taskId)?.tally;
  };

  const moved = (): number => {
    settle();

    return tallyMoved;
  };

  const taskPullRequests = (): readonly TaskPullRequests[] => {
    settle();

    if (listed?.at !== linesMoved) {
      listed = {
        at: linesMoved,
        list: [...derived.values()].flatMap(({ listing }) =>
          listing === undefined ? [] : [listing],
        ),
      };
    }

    return listed.list;
  };

  return {
    drawn,
    graced,
    holds: (taskId) => rowsOf.has(taskId),
    tallyOf,
    moved,
    taskPullRequests,
  };
}
