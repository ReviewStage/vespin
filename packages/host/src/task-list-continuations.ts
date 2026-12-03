import { type ContinuedBy, continuedByOf } from "@repo/features/task-list-live";
import { KEPT_BY_SCOPE, type RowCollection, scopedCollection } from "@repo/sync";
import { createLiveQueryCollection, eq, groupKeys, isNull, not, toArray } from "@tanstack/db";
import { Effect, type Scope } from "effect";
import type { QueryCollection } from "./drawn-rows.js";
import type { AgentRow } from "./task-list-rows.js";

export interface Continued {
  readonly agentId: string | undefined;
  readonly continuedBy: ContinuedBy;
}

export function taskListContinuations(
  agents: RowCollection<AgentRow, string>,
): Effect.Effect<QueryCollection<Continued>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const sources = yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ agent: agents })
            .where(({ agent }) => not(isNull(agent.startedFrom)))
            .groupBy(groupKeys(({ agent }) => agent.startedFrom?.agentId))
            .select(({ agent }) => ({ agentId: agent.startedFrom?.agentId })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );

    const groups = yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q.from({ source: sources }).select(({ source }) => ({
            agentId: source.agentId,
            agents: toArray(
              q
                .from({ agent: agents })
                .where(({ agent }) => eq(agent.startedFrom?.agentId, source.agentId))
                .orderBy(({ agent }) => agent.createdAt)
                .orderBy(({ agent }) => agent.id, { stringSort: "lexical" }),
            ),
          })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );

    return yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q.from({ group: groups }).fn.select(({ group }) => ({
            agentId: group.agentId,
            continuedBy: continuedByOf(group.agents),
          })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );
  });
}
