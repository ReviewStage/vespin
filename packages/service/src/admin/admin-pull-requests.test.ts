import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { hostedUsage } from "@repo/database/schemas/usage";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openedPullRequest,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { DAILY_COUNT } from "@repo/features/admin-overview-vocabulary";
import {
  ADMIN_METRICS_SCOPE,
  ADMIN_METRICS_WINDOW,
  ADMIN_WORKSPACES_KIND,
} from "@repo/features/admin-wire";
import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect } from "vitest";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { readAdminAccountSource } from "./admin-account-queries.js";
import { readAdminCost } from "./admin-cost-queries.js";
import { readAdminDashboardSources } from "./admin-overview-queries.js";
import { readAdminWorkspaceSource, readAdminWorkspacesSource } from "./admin-workspaces-queries.js";

const MERGED_DAY = "2026-11-10";
const MERGED_AT = Date.parse(`${MERGED_DAY}T12:00:00Z`);
const NOW = Date.parse("2026-11-12T12:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

function mergedPullRequest(number: number) {
  return {
    number,
    title: "Fix the flaky export",
    url: `https://github.com/acme/api/pull/${number}`,
    state: PULL_REQUEST_STATE.MERGED,
    checks: CHECK_SUMMARY.NONE,
    additions: 1,
    deletions: 1,
    changedFiles: 1,
    mergedAt: MERGED_AT,
  };
}

it.layer(getTestDB())("merged pull request counts across admin queries", (it) => {
  it.effect(
    "counts one pull request shared by multiple agents once in totals and once per member",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const workspace = yield* openWorkspace(ada);
        yield* joinWorkspace(workspace, grace, WORKSPACE_ROLE.MEMBER);

        const adaFirst = yield* openAgentOnOwnTask(ada, workspace);
        const adaSecond = yield* openAgentOnOwnTask(ada, workspace);
        const adaWithoutPr = yield* openAgentOnOwnTask(ada, workspace);
        const graceAgent = yield* openAgentOnOwnTask(grace, workspace);
        const startedAt = new Date("2026-11-09T12:00:00Z");

        for (const agentId of [adaFirst, adaSecond, adaWithoutPr, graceAgent]) {
          yield* db
            .update(agentTable)
            .set({ createdAt: startedAt })
            .where(eq(agentTable.id, agentId));
        }

        const pr = mergedPullRequest(42);
        yield* openedPullRequest(ada, adaFirst, pr, "acme/api");
        yield* openedPullRequest(ada, adaSecond, pr, "Acme/API");
        yield* openedPullRequest(grace, graceAgent, pr, "ACME/api");

        yield* db.insert(hostedUsage).values([
          { userId: ada, day: MERGED_DAY, calls: 0, dictationSeconds: 60, voiceSeconds: 0 },
          { userId: grace, day: MERGED_DAY, calls: 0, dictationSeconds: 60, voiceSeconds: 0 },
        ]);

        const { overview } = yield* readAdminDashboardSources({
          now: NOW,
          scope: ADMIN_METRICS_SCOPE.ALL,
          windowDays: ADMIN_METRICS_WINDOW.WEEK,
        });

        expect(overview.daily.get(DAILY_COUNT.PRS_MERGED)?.get(MERGED_DAY)).toBe(1);
        expect(overview.prsOpened).toEqual({ opened: 1, merged: 1 });
        expect(overview.accountCounts.prsMerged.get(ada)).toBe(1);
        expect(overview.accountCounts.prsMerged.get(grace)).toBe(1);

        const cost = yield* readAdminCost({
          now: NOW,
          scope: ADMIN_METRICS_SCOPE.ALL,
          windowDays: ADMIN_METRICS_WINDOW.WEEK,
        }).pipe(Effect.provide(modelCatalogOf([])));

        expect(cost.perMergedPullRequest.mergedPullRequests).toBe(1);
        expect(cost.perMergedPullRequest.spendUsd).toBeCloseTo(cost.totals.spendUsd, 10);
        expect(cost.topAccounts.find((account) => account.id === ada)?.mergedPullRequests).toBe(1);
        expect(cost.topAccounts.find((account) => account.id === grace)?.mergedPullRequests).toBe(
          1,
        );

        const workspaces = yield* readAdminWorkspacesSource({
          now: NOW,
          scope: ADMIN_METRICS_SCOPE.ALL,
          kind: ADMIN_WORKSPACES_KIND.ALL,
          search: undefined,
        });

        expect(workspaces.rows.find((row) => row.id === workspace)?.prsMergedWeek).toBe(1);

        const detail = yield* readAdminWorkspaceSource({ now: NOW, id: workspace });

        expect(detail?.row.prsMergedWeek).toBe(1);

        const account = yield* readAdminAccountSource({
          userId: ada,
          now: NOW,
          windowDays: ADMIN_METRICS_WINDOW.WEEK,
        });

        expect(account.totals.agentsStarted).toBe(3);
        expect(account.totals.pullRequestsOpened).toBe(1);
        expect(account.totals.pullRequestsMerged).toBe(1);
      }),
  );
});
