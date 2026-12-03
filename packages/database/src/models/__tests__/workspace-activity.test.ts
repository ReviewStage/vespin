/**
 * workspace-activity.test.ts -- a workspace's month of work over a real dialect: the coding agents started in it and the pull requests its agents merged in it, by member and repository, and no other workspace's, month's, or member's. Synthetic accounts, workspaces, agents, and pull requests throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND, CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openedPullRequest,
  openWorkspace,
  WORKSPACE_ROLE,
} from "../../testing/index.js";
import {
  workspaceMonthAgentsStarted,
  workspaceMonthMergedPullRequests,
} from "../workspace-activity.js";

const NOVEMBER = new Date("2026-11-16T12:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** An open pull request of the number. */
function pullRequest(number: number) {
  return {
    number,
    title: "Fix the flaky export",
    url: `https://github.com/acme/api/pull/${number}`,
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.NONE,
    additions: 1,
    deletions: 1,
    changedFiles: 1,
  };
}

/** A pull request of the number, merged at the instant. */
function mergedPullRequest(number: number, mergedAt: string) {
  return {
    ...pullRequest(number),
    state: PULL_REQUEST_STATE.MERGED,
    mergedAt: Date.parse(mergedAt),
  };
}

it.layer(getTestDB())("a workspace's month of work", (it) => {
  it.effect(
    "counts the coding agents started in the month and the pull requests merged in it, by member and repository, or one member's alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const [acme, globex] = [yield* openWorkspace(ada), yield* openWorkspace(ada)];
        yield* joinWorkspace(acme, grace, WORKSPACE_ROLE.MEMBER);
        const first = yield* openAgentOnOwnTask(ada, acme);
        const second = yield* openAgentOnOwnTask(ada, acme);
        const graces = yield* openAgentOnOwnTask(grace, acme);
        const october = yield* openAgentOnOwnTask(ada, acme);
        const elsewhere = yield* openAgentOnOwnTask(ada, globex);
        const manager = yield* openAgentOnOwnTask(ada, acme);
        const started = new Date("2026-11-03T00:00:00Z");

        for (const agent of [first, second, graces, elsewhere, manager]) {
          yield* db.update(agentTable).set({ createdAt: started }).where(eq(agentTable.id, agent));
        }

        // A Manager is no coding agent: neither its start nor its pull requests count.
        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, manager));

        yield* db
          .update(agentTable)
          .set({ createdAt: new Date("2026-10-31T23:59:59Z") })
          .where(eq(agentTable.id, october));

        // Ada's two agents share #1, which counts once for her; Grace's agent is linked to it too.
        yield* openedPullRequest(ada, first, mergedPullRequest(1, "2026-11-10T00:00:00Z"));
        yield* openedPullRequest(ada, second, mergedPullRequest(1, "2026-11-10T00:00:00Z"));
        yield* openedPullRequest(grace, graces, mergedPullRequest(1, "2026-11-10T00:00:00Z"));
        yield* openedPullRequest(ada, first, mergedPullRequest(2, "2026-12-01T00:00:00Z"));
        yield* openedPullRequest(ada, second, pullRequest(3));
        yield* openedPullRequest(ada, october, mergedPullRequest(4, "2026-11-30T23:59:59Z"));
        yield* openedPullRequest(ada, elsewhere, mergedPullRequest(5, "2026-11-10T00:00:00Z"));
        yield* openedPullRequest(ada, manager, mergedPullRequest(6, "2026-11-10T00:00:00Z"));

        // Each member's agents started by repository, and the numbers of their merged pull requests by repository.
        const startedBy = new Map<string, Map<string | null, number>>();

        for (const row of yield* workspaceMonthAgentsStarted(acme, NOVEMBER, null)) {
          startedBy.set(
            row.userId,
            (startedBy.get(row.userId) ?? new Map()).set(row.repository, row.agents),
          );
        }

        const merged = new Map<string, Map<string, Set<number>>>();

        for (const row of yield* workspaceMonthMergedPullRequests(acme, NOVEMBER, null)) {
          const ofMember = merged.get(row.userId) ?? new Map<string, Set<number>>();
          ofMember.set(row.repository, (ofMember.get(row.repository) ?? new Set()).add(row.number));
          merged.set(row.userId, ofMember);
        }

        assert.deepEqual(
          startedBy,
          new Map([
            [ada, new Map([["acme/api", 2]])],
            [grace, new Map([["acme/api", 1]])],
          ]),
        );
        assert.deepEqual(
          merged,
          new Map([
            [ada, new Map([["acme/api", new Set([1, 4])]])],
            [grace, new Map([["acme/api", new Set([1])]])],
          ]),
        );
        assert.deepEqual(
          (yield* workspaceMonthMergedPullRequests(acme, NOVEMBER, grace)).map((row) => [
            row.userId,
            row.number,
          ]),
          [[grace, 1]],
        );
      }),
  );
});
