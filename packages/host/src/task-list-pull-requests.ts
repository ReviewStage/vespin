import { agentPullRequestOf } from "@repo/features/task-list-live";
import type { ListedPullRequest } from "@repo/features/task-wire";
import { KEPT_BY_SCOPE, type RowCollection, scopedCollection } from "@repo/sync";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect, type Scope } from "effect";
import { listedOf } from "./drawn-rows.js";
import type { AgentRow } from "./task-list-rows.js";

export interface TaskListPullRequests {
  readonly agentPullRequests: () => readonly ListedPullRequest[];
}

export function taskListPullRequests(
  agents: RowCollection<AgentRow, string>,
): Effect.Effect<TaskListPullRequests, never, Scope.Scope> {
  return Effect.gen(function* () {
    const byAgent = yield* scopedCollection(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ agent: agents })
            .fn.select(({ agent }) => ({ listed: agentPullRequestOf(agent) })),
        gcTime: KEPT_BY_SCOPE,
        startSync: true,
      }),
    );

    return { agentPullRequests: yield* listedOf(byAgent, (row) => row.listed) };
  });
}
