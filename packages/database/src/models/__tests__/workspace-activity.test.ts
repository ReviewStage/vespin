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
  workspaceDb,
} from "../../testing/index.js";
import {
  earliestWorkspaceAgent,
  workspaceAgentsStarted,
  workspaceAgentsStartedByDay,
  workspaceMergedPullRequests,
} from "../workspace-activity.js";

const NOVEMBER = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-12-01T00:00:00Z") };

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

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

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, manager));

        yield* db
          .update(agentTable)
          .set({ createdAt: new Date("2026-10-31T23:59:59Z") })
          .where(eq(agentTable.id, october));

        yield* openedPullRequest(ada, first, mergedPullRequest(1, "2026-11-10T00:00:00Z"));
        yield* openedPullRequest(
          ada,
          second,
          mergedPullRequest(1, "2026-11-10T00:00:00Z"),
          "Acme/API",
        );
        yield* openedPullRequest(grace, graces, mergedPullRequest(1, "2026-11-10T00:00:00Z"));
        yield* openedPullRequest(ada, first, mergedPullRequest(2, "2026-12-01T00:00:00Z"));
        yield* openedPullRequest(ada, second, pullRequest(3));
        yield* openedPullRequest(ada, october, mergedPullRequest(4, "2026-11-30T23:59:59Z"));
        yield* openedPullRequest(ada, elsewhere, mergedPullRequest(5, "2026-11-10T00:00:00Z"));
        yield* openedPullRequest(ada, manager, mergedPullRequest(6, "2026-11-10T00:00:00Z"));

        const startedBy = new Map<string, Map<string | null, number>>();

        for (const row of yield* workspaceAgentsStarted(
          yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
          NOVEMBER.from,
          NOVEMBER.to,
          null,
        )) {
          startedBy.set(
            row.userId,
            (startedBy.get(row.userId) ?? new Map()).set(row.repository, row.agents),
          );
        }

        const merged = new Map<string, Map<string, Set<number>>>();

        for (const row of yield* workspaceMergedPullRequests(
          yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
          NOVEMBER.from,
          NOVEMBER.to,
          null,
        )) {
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
          (yield* workspaceMergedPullRequests(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER.from,
            NOVEMBER.to,
            grace,
          )).map((row) => [row.userId, row.number]),
          [[grace, 1]],
        );
      }),
  );

  it.effect(
    "counts coding agents started by UTC day across a span, and names the first agent of any kind's start, or one member's alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(ada);
        yield* joinWorkspace(acme, grace, WORKSPACE_ROLE.MEMBER);

        const startedAt = [
          [yield* openAgentOnOwnTask(ada, acme), "2026-11-03T23:30:00Z"],
          [yield* openAgentOnOwnTask(ada, acme), "2026-11-03T00:10:00Z"],
          [yield* openAgentOnOwnTask(grace, acme), "2026-11-04T08:00:00Z"],
          [yield* openAgentOnOwnTask(ada, acme), "2026-06-01T00:00:00Z"],
          [yield* openAgentOnOwnTask(grace, acme), "2025-12-31T23:59:59Z"],
        ] as const;

        for (const [agent, at] of startedAt) {
          yield* db
            .update(agentTable)
            .set({ createdAt: new Date(at) })
            .where(eq(agentTable.id, agent));
        }

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER, createdAt: new Date("2025-11-15T12:00:00Z") })
          .where(eq(agentTable.id, yield* openAgentOnOwnTask(ada, acme)));

        const owned = yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER);

        const span = (member: string | null) =>
          workspaceAgentsStartedByDay(
            owned,
            new Date("2026-01-01T00:00:00Z"),
            new Date("2026-12-01T00:00:00Z"),
            member,
          );

        const days = (rows: readonly { day: string; agents: number }[]) =>
          new Map(rows.map((row) => [row.day, row.agents]));

        assert.deepEqual(
          days(yield* span(null)),
          new Map([
            ["2026-06-01", 1],
            ["2026-11-03", 2],
            ["2026-11-04", 1],
          ]),
        );
        assert.deepEqual(days(yield* span(grace)), new Map([["2026-11-04", 1]]));
        assert.deepEqual(
          yield* earliestWorkspaceAgent(yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER), null),
          new Date("2025-11-15T12:00:00Z"),
        );
        assert.deepEqual(
          yield* earliestWorkspaceAgent(yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER), grace),
          new Date("2025-12-31T23:59:59Z"),
        );
        assert.equal(
          yield* earliestWorkspaceAgent(
            yield* workspaceDb(ada, yield* openWorkspace(ada), WORKSPACE_ROLE.OWNER),
            null,
          ),
          undefined,
        );
      }),
  );
});
