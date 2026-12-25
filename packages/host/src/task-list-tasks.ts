import type { ListedAgent } from "@repo/features/agent-wire";
import {
  type AgentsTally,
  type ArchivedActivity,
  agentPinOf,
  listedAgentOf,
  summaryOfTally,
  taskSummaryOf,
} from "@repo/features/task-list-live";
import type { TaskAgentPin, TaskSummary } from "@repo/features/task-wire";
import { KEPT_BY_SCOPE, type RowCollection, scopedCollection } from "@repo/sync";
import {
  type Collection,
  createLiveQueryCollection,
  eq,
  isNull,
  isUndefined,
  not,
} from "@tanstack/db";
import { Effect, type Scope } from "effect";
import { listedOf, type QueryCollection } from "./drawn-rows.js";
import { heldOrder, mergedInOrder } from "./held-order.js";
import { keyedListLog } from "./list-moves.js";
import type { Continued } from "./task-list-continuations.js";
import type { AgentRow, PastGrace, PlanRow } from "./task-list-rows.js";
import type { PlanTallies } from "./task-list-tallies.js";

export interface ApartPlans {
  readonly drawn: (keys: readonly string[], rowOf: (key: string) => PlanRow | undefined) => void;
  readonly rows: () => readonly PlanRow[];
  readonly row: (key: string) => PlanRow | undefined;
}

export interface TaskListSources {
  readonly plans: RowCollection<PlanRow, string>;
  readonly apart: ApartPlans;
  readonly agents: RowCollection<AgentRow, string>;
  readonly pastGrace: Collection<PastGrace, string>;
  readonly continuations: QueryCollection<Continued>;
  readonly archived: ArchivedSummaries;
  readonly tallies: Pick<PlanTallies, "tallyOf" | "moved">;
}

interface ArchivedSummaries {
  readonly activityOf: (taskId: string) => ArchivedActivity | undefined;
  readonly moved: () => number;
}

export interface TaskListTasks {
  readonly plans: () => readonly TaskSummary[];
  readonly livePlans: () => readonly PlanRow[];
  readonly liveSummarized: (rows: readonly PlanRow[]) => void;
  readonly apartSummarized: (keys: readonly string[]) => void;
  readonly taskAgents: () => readonly ListedAgent[];
  readonly taskAgentPins: () => readonly TaskAgentPin[];
}

function mainOf<Row>(row: Row | undefined): Row {
  if (row === undefined) throw new Error("Full join returned no main row.");

  return row;
}

function newestFirst(
  one: { readonly createdAt: number; readonly id: string },
  other: { readonly createdAt: number; readonly id: string },
): number {
  if (one.createdAt !== other.createdAt) return other.createdAt - one.createdAt;

  return one.id > other.id ? -1 : one.id < other.id ? 1 : 0;
}

export function apartPlans(): ApartPlans {
  const held = heldOrder<PlanRow>(newestFirst);

  return {
    drawn: (keys, rowOf) => {
      for (const key of keys) {
        const row = rowOf(key);

        if (row === undefined) held.delete(key);
        else held.set(key, row);
      }
    },
    rows: held.entries,
    row: held.get,
  };
}

function mergedNewestFirst(
  live: readonly TaskSummary[],
  apart: readonly TaskSummary[],
): readonly TaskSummary[] {
  return mergedInOrder(live, apart, newestFirst);
}

export function taskListTasks(
  sources: TaskListSources,
): Effect.Effect<TaskListTasks, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { plans, apart, agents, pastGrace, continuations, archived, tallies } = sources;

    const listed = yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ agent: agents })
            .fullJoin({ grace: pastGrace }, ({ agent, grace }) => eq(agent.id, grace.agentId))
            .fullJoin({ continued: continuations }, ({ agent, continued }) =>
              eq(agent.id, continued.agentId),
            )
            .where(({ agent }) => not(isUndefined(agent.id)))
            .orderBy(({ agent }) => agent.createdAt)
            .orderBy(({ agent }) => agent.id, { stringSort: "lexical" })
            .fn.select(({ agent, grace, continued }) => ({
              listed: listedAgentOf(mainOf(agent), grace !== undefined, continued?.continuedBy),
            })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );

    const summaries = yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ plan: plans })
            .orderBy(({ plan }) => plan.createdAt, "desc")
            .orderBy(({ plan }) => plan.id, { direction: "desc", stringSort: "lexical" })
            .fn.select(({ plan }) => ({ plan })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );

    const pins = yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ agent: agents })
            .where(({ agent }) => not(isNull(agent.pinnedAt)))
            .where(({ agent }) => isNull(agent.archivedAt))
            .fn.select(({ agent }) => ({ pin: agentPinOf(agent) })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );

    const ordered = yield* listedOf(summaries, (row) => row.plan);
    const logged = keyedListLog<TaskSummary>((summary) => summary.id);

    const drawnOf = new WeakMap<
      PlanRow,
      {
        readonly tally: AgentsTally | undefined;
        readonly apart: ArchivedActivity | undefined;
        readonly summary: TaskSummary;
      }
    >();

    const apartDrawnOf = new WeakMap<
      PlanRow,
      { readonly apart: ArchivedActivity | undefined; readonly summary: TaskSummary }
    >();

    let summarized:
      | {
          readonly from: readonly PlanRow[];
          readonly held: readonly PlanRow[];
          readonly at: number;
          readonly tallied: number;
          readonly list: readonly TaskSummary[];
        }
      | undefined;

    const summaryOf = (plan: PlanRow): TaskSummary => {
      const tally = tallies.tallyOf(plan.id);
      const apart = archived.activityOf(plan.id);
      const drawn = drawnOf.get(plan);

      if (drawn !== undefined && drawn.tally === tally && drawn.apart === apart) {
        return drawn.summary;
      }

      const summary = taskSummaryOf(plan, summaryOfTally(tally, apart));
      drawnOf.set(plan, { tally, apart, summary });

      return summary;
    };

    const apartSummaryOf = (plan: PlanRow): TaskSummary => {
      const activity = archived.activityOf(plan.id);
      const drawn = apartDrawnOf.get(plan);

      if (drawn?.apart === activity && drawn !== undefined) return drawn.summary;
      const summary = taskSummaryOf(plan, summaryOfTally(undefined, activity));
      apartDrawnOf.set(plan, { apart: activity, summary });

      return summary;
    };

    const summariesNow = (): readonly TaskSummary[] => {
      const from = ordered();
      const held = apart.rows();
      const at = archived.moved();
      const tallied = tallies.moved();

      if (
        summarized?.from !== from ||
        summarized.held !== held ||
        summarized.at !== at ||
        summarized.tallied !== tallied
      ) {
        summarized = {
          from,
          held,
          at,
          tallied,
          list: logged(mergedNewestFirst(from.map(summaryOf), held.map(apartSummaryOf))),
        };
      }

      return summarized.list;
    };

    const liveSummarized = (rows: readonly PlanRow[]) => {
      for (const row of rows) summaryOf(row);
    };

    const apartSummarized = (keys: readonly string[]) => {
      for (const key of keys) {
        const row = apart.row(key);

        if (row !== undefined) apartSummaryOf(row);
      }
    };

    return {
      plans: summariesNow,
      livePlans: ordered,
      liveSummarized,
      apartSummarized,
      taskAgents: yield* listedOf(listed, (row) => row.listed),
      taskAgentPins: yield* listedOf(pins, (row) => row.pin),
    };
  });
}
