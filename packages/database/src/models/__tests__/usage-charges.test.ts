import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { BILLING_TOKEN_SOURCE } from "@repo/features/billing-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import {
  getTestDB,
  openAgentOnOwnTask,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { USAGE_KIND } from "../../usage-vocabulary.js";
import { recordSandboxOwner } from "../sandbox-owners.js";
import {
  earliestWorkspaceUsage,
  markUsageChargesSent,
  recordUsageCharges,
  type UsageCharge,
  unsentChargeIdsOf,
  unsentSandboxChargeIds,
  unsentUsageChargesOf,
  workspaceMonthDayTotals,
  workspaceMonthMemberTotals,
  workspaceMonthRepositoryTotals,
  workspaceMonthTopAgents,
  workspaceMonthTotals,
  workspaceRangeSandboxDayTotals,
} from "../usage-charges.js";

const NOVEMBER = new Date("2026-11-16T12:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

function sessionCharge(
  organizationId: string,
  userId: string | null,
  amountMicroUsd: number,
  occurredAt: string,
): UsageCharge {
  const sandboxName = `agent-sandbox-${randomUUID()}`;

  return {
    organizationId,
    userId,
    kind: USAGE_KIND.SANDBOX_SESSION,
    sourceId: `sbx_${randomUUID()}`,
    figures: {
      sandboxName,
      status: "stopped",
      region: "iad1",
      vcpus: 4,
      memoryMb: 8192,
      startedAt: null,
      stoppedAt: null,
      durationMs: 60_000,
      billedMinutes: 1,
      activeCpuMs: null,
      ingressBytes: null,
      egressBytes: null,
      cpuMicroUsdPerHour: 128_000,
      memoryMicroUsdPerGbHour: 21_200,
      transferMicroUsdPerGb: 150_000,
    },
    amountMicroUsd,
    occurredAt: new Date(occurredAt),
  };
}

it.layer(getTestDB())("the usage ledger", (it) => {
  it.effect("charges an item once, however often it is recorded", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const acme = yield* openWorkspace(owner);
      const first = sessionCharge(acme, owner, 2_500, "2026-11-10T00:00:00Z");
      const other = sessionCharge(acme, owner, 400, "2026-11-11T00:00:00Z");

      assert.equal(yield* recordUsageCharges([first]), 1);
      assert.equal(yield* recordUsageCharges([{ ...first, amountMicroUsd: 9_999 }, other]), 1);

      assert.deepEqual(yield* workspaceMonthTotals(acme, NOVEMBER), [
        { kind: USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 2_900 },
      ]);
    }),
  );

  it.effect("totals a month of the workspace's own charges alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const [acme, globex] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];

      yield* recordUsageCharges([
        sessionCharge(acme, owner, 1_000, "2026-11-01T00:00:00Z"),
        sessionCharge(acme, owner, 2_000, "2026-11-30T23:59:59Z"),
        sessionCharge(acme, owner, 40_000, "2026-10-31T23:59:59Z"),
        sessionCharge(acme, owner, 80_000, "2026-12-01T00:00:00Z"),
        sessionCharge(globex, owner, 700_000, "2026-11-15T00:00:00Z"),
      ]);

      assert.deepEqual(yield* workspaceMonthTotals(acme, NOVEMBER), [
        { kind: USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 3_000 },
      ]);
    }),
  );

  it.effect("totals a month of the workspace's charges by member, a drive's fill under none", () =>
    Effect.gen(function* () {
      const [ada, grace] = [yield* openAccount, yield* openAccount];
      const [acme, globex] = [yield* openWorkspace(ada), yield* openWorkspace(ada)];

      yield* recordUsageCharges([
        sessionCharge(acme, ada, 1_000, "2026-11-02T00:00:00Z"),
        sessionCharge(acme, ada, 500, "2026-11-03T00:00:00Z"),
        sessionCharge(acme, grace, 300, "2026-11-04T00:00:00Z"),
        sessionCharge(acme, null, 70, "2026-11-05T00:00:00Z"),
        sessionCharge(globex, grace, 900_000, "2026-11-06T00:00:00Z"),
      ]);

      const totals = yield* workspaceMonthMemberTotals(acme, NOVEMBER);

      assert.deepEqual(
        new Map(totals.map((total) => [total.userId, total.amountMicroUsd])),
        new Map([
          [ada, 1_500],
          [grace, 300],
          [null, 70],
        ]),
      );
    }),
  );

  it.effect(
    "totals a month of the workspace's charges by UTC day and member, or one member's alone, and reads when each began",
    () =>
      Effect.gen(function* () {
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const [acme, globex] = [yield* openWorkspace(ada), yield* openWorkspace(ada)];

        yield* recordUsageCharges([
          sessionCharge(acme, ada, 1_000, "2026-11-02T00:00:00Z"),
          sessionCharge(acme, ada, 500, "2026-11-02T23:59:59Z"),
          sessionCharge(acme, grace, 300, "2026-11-02T12:00:00Z"),
          sessionCharge(acme, ada, 40, "2026-11-03T00:00:00Z"),
          sessionCharge(acme, null, 70, "2026-11-03T08:00:00Z"),
          sessionCharge(acme, grace, 9_000, "2026-09-30T23:59:59Z"),
          sessionCharge(acme, ada, 8_000, "2026-12-01T00:00:00Z"),
          sessionCharge(globex, grace, 900_000, "2026-11-02T00:00:00Z"),
        ]);

        assert.deepEqual(
          new Set(
            yield* workspaceMonthDayTotals(
              yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
              NOVEMBER,
              null,
            ),
          ),
          new Set([
            { day: "2026-11-02", userId: ada, amountMicroUsd: 1_500 },
            { day: "2026-11-02", userId: grace, amountMicroUsd: 300 },
            { day: "2026-11-03", userId: ada, amountMicroUsd: 40 },
            { day: "2026-11-03", userId: null, amountMicroUsd: 70 },
          ]),
        );
        assert.deepEqual(
          yield* workspaceMonthDayTotals(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER,
            grace,
          ),
          [{ day: "2026-11-02", userId: grace, amountMicroUsd: 300 }],
        );
        assert.deepEqual(
          yield* earliestWorkspaceUsage(yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER), null),
          new Date("2026-09-30T23:59:59Z"),
        );
        assert.deepEqual(
          yield* earliestWorkspaceUsage(yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER), ada),
          new Date("2026-11-02T00:00:00Z"),
        );
        assert.equal(
          yield* earliestWorkspaceUsage(yield* workspaceDb(ada, globex, WORKSPACE_ROLE.OWNER), ada),
          undefined,
        );
      }),
  );

  it.effect(
    "totals a month of the workspace's charges by its agents' repository and by agent, or one member's alone",
    () =>
      Effect.gen(function* () {
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const [acme, globex] = [yield* openWorkspace(ada), yield* openWorkspace(ada)];
        const api = yield* openAgentOnOwnTask(ada, acme);
        const web = yield* openAgentOnOwnTask(grace, acme);
        const elsewhere = yield* openAgentOnOwnTask(ada, globex);
        const moved = yield* openAgentOnOwnTask(ada, acme);
        const db = yield* Database;
        yield* db.update(agentTable).set({ repository: "acme/web" }).where(eq(agentTable.id, web));

        const ran = Effect.fnUntraced(function* (
          organizationId: string,
          userId: string | null,
          agentId: string | null,
          amountMicroUsd: number,
          billedMinutes: number,
        ) {
          const made = sessionCharge(
            organizationId,
            userId,
            amountMicroUsd,
            "2026-11-10T00:00:00Z",
          );

          const sandboxName = made.figures.sandboxName;

          yield* recordSandboxOwner({
            sandboxName,
            organizationId,
            agentId,
            userId,
            createdAt: new Date("2026-11-10T00:00:00Z"),
          });

          return { ...made, figures: { ...made.figures, billedMinutes } };
        });

        yield* recordUsageCharges([
          yield* ran(acme, ada, api, 1_000, 3),
          yield* ran(acme, ada, api, 500, 2),
          yield* ran(acme, grace, web, 300, 7),
          yield* ran(acme, null, null, 70, 1),
          yield* ran(globex, ada, elsewhere, 900_000, 60),
          yield* ran(acme, ada, moved, 30, 4),
        ]);

        yield* db
          .update(agentTable)
          .set({ organizationId: globex })
          .where(eq(agentTable.id, moved));

        assert.deepEqual(
          yield* workspaceMonthRepositoryTotals(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER,
            null,
          ),
          [
            { repository: "acme/api", amountMicroUsd: 1_500, sessions: 2, billedMinutes: 5 },
            { repository: "acme/web", amountMicroUsd: 300, sessions: 1, billedMinutes: 7 },
            { repository: null, amountMicroUsd: 100, sessions: 2, billedMinutes: 5 },
          ],
        );
        assert.deepEqual(
          (yield* workspaceMonthTopAgents(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER,
            null,
          )).map((row) => [row.agentId, row.userId, row.amountMicroUsd]),
          [
            [api, ada, 1_500],
            [web, grace, 300],
          ],
        );
        assert.deepEqual(
          (yield* workspaceMonthTopAgents(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER,
            grace,
          )).map((row) => row.agentId),
          [web],
        );
        assert.deepEqual(
          (yield* workspaceMonthRepositoryTotals(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            NOVEMBER,
            grace,
          )).map((row) => row.repository),
          ["acme/web"],
        );
      }),
  );

  it.effect(
    "reads the charges not yet sent by their row ids or their items' ids, and none once stamped sent",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const acme = yield* openWorkspace(owner);

        const charges = [
          sessionCharge(acme, owner, 100, "2026-11-10T00:00:00Z"),
          sessionCharge(acme, owner, 200, "2026-11-11T00:00:00Z"),
        ];

        yield* recordUsageCharges(charges);
        const sources = charges.map((charge) => charge.sourceId);
        const ids = yield* unsentChargeIdsOf(USAGE_KIND.SANDBOX_SESSION, [...sources, "sbx_none"]);
        const unsent = yield* unsentUsageChargesOf([...ids, randomUUID()]);

        assert.deepEqual(unsent.map((charge) => charge.amountMicroUsd).toSorted(), [100, 200]);
        assert.deepEqual(
          unsent.map((charge) => charge.organizationId),
          [acme, acme],
        );

        yield* markUsageChargesSent(ids.slice(0, 1), NOVEMBER);

        assert.deepEqual(
          yield* unsentChargeIdsOf(USAGE_KIND.SANDBOX_SESSION, sources),
          ids.slice(1),
        );
        assert.deepEqual(
          (yield* unsentUsageChargesOf(ids)).map((charge) => charge.id),
          ids.slice(1),
        );
      }),
  );

  it.effect("reads a sandbox's session charges not yet sent by its name alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const acme = yield* openWorkspace(owner);
      const sandboxName = `agent-sandbox-${randomUUID()}`;

      const ofSandbox = (amountMicroUsd: number) => {
        const made = sessionCharge(acme, owner, amountMicroUsd, "2026-11-10T00:00:00Z");

        return { ...made, figures: { ...made.figures, sandboxName } };
      };

      const charges = [
        ofSandbox(100),
        ofSandbox(200),
        sessionCharge(acme, owner, 300, "2026-11-10T00:00:00Z"),
      ];

      yield* recordUsageCharges(charges);

      const ids = yield* unsentChargeIdsOf(
        USAGE_KIND.SANDBOX_SESSION,
        charges.slice(0, 2).map((charge) => charge.sourceId),
      );

      assert.deepEqual(yield* unsentSandboxChargeIds(sandboxName), ids);

      yield* markUsageChargesSent(ids.slice(0, 1), NOVEMBER);

      assert.deepEqual(yield* unsentSandboxChargeIds(sandboxName), ids.slice(1));
    }),
  );

  it.effect(
    "totals sandbox billed minutes by UTC day, member, and source within a range, isolated by workspace and member",
    () =>
      Effect.gen(function* () {
        const [ada, grace] = [yield* openAccount, yield* openAccount];
        const [acme, globex] = [yield* openWorkspace(ada), yield* openWorkspace(ada)];
        const interactive = yield* openAgentOnOwnTask(ada, acme);
        const manager = yield* openAgentOnOwnTask(ada, acme);
        const automation = yield* openAgentOnOwnTask(grace, acme);
        const elsewhere = yield* openAgentOnOwnTask(ada, globex);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, manager));

        yield* db
          .update(agentTable)
          .set({
            automationOrigin: {
              name: "Nightly check",
              firing: {
                kind: AUTOMATION_FIRING.SCHEDULE,
                dueAt: Date.parse("2026-11-10T00:00:00Z"),
              },
              prompt: "Run checks",
            },
          })
          .where(eq(agentTable.id, automation));

        const ran = Effect.fnUntraced(function* (
          organizationId: string,
          userId: string | null,
          agentId: string | null,
          billedMinutes: number,
          occurredAt: string,
        ) {
          const made = sessionCharge(organizationId, userId, 1_000, occurredAt);

          yield* recordSandboxOwner({
            sandboxName: made.figures.sandboxName,
            organizationId,
            agentId,
            userId,
            createdAt: new Date(occurredAt),
          });

          return { ...made, figures: { ...made.figures, billedMinutes } };
        });

        yield* recordUsageCharges([
          yield* ran(acme, ada, interactive, 30, "2026-11-10T09:00:00Z"),
          yield* ran(acme, ada, interactive, 15, "2026-11-10T18:00:00Z"),
          yield* ran(acme, ada, manager, 20, "2026-11-10T12:00:00Z"),
          yield* ran(acme, grace, automation, 45, "2026-11-11T08:00:00Z"),
          yield* ran(acme, null, null, 10, "2026-11-11T10:00:00Z"),
          yield* ran(acme, ada, interactive, 99, "2026-11-09T23:59:59Z"),
          yield* ran(acme, ada, interactive, 88, "2026-11-12T00:00:00Z"),
          yield* ran(globex, ada, elsewhere, 120, "2026-11-10T12:00:00Z"),
        ]);

        const from = new Date("2026-11-10T00:00:00Z");
        const to = new Date("2026-11-12T00:00:00Z");

        const all = yield* workspaceRangeSandboxDayTotals(
          yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
          from,
          to,
          null,
        );

        expect(new Set(all)).toEqual(
          new Set([
            {
              day: "2026-11-10",
              userId: ada,
              source: BILLING_TOKEN_SOURCE.INTERACTIVE,
              billedMinutes: 45,
            },
            {
              day: "2026-11-10",
              userId: ada,
              source: BILLING_TOKEN_SOURCE.MANAGER,
              billedMinutes: 20,
            },
            {
              day: "2026-11-11",
              userId: grace,
              source: BILLING_TOKEN_SOURCE.AUTOMATION,
              billedMinutes: 45,
            },
            {
              day: "2026-11-11",
              userId: null,
              source: BILLING_TOKEN_SOURCE.INTERACTIVE,
              billedMinutes: 10,
            },
          ]),
        );

        expect(
          yield* workspaceRangeSandboxDayTotals(
            yield* workspaceDb(ada, acme, WORKSPACE_ROLE.OWNER),
            from,
            to,
            grace,
          ),
        ).toEqual([
          {
            day: "2026-11-11",
            userId: grace,
            source: BILLING_TOKEN_SOURCE.AUTOMATION,
            billedMinutes: 45,
          },
        ]);

        expect(
          yield* workspaceRangeSandboxDayTotals(
            yield* workspaceDb(ada, globex, WORKSPACE_ROLE.OWNER),
            from,
            to,
            null,
          ),
        ).toEqual([
          {
            day: "2026-11-10",
            userId: ada,
            source: BILLING_TOKEN_SOURCE.INTERACTIVE,
            billedMinutes: 120,
          },
        ]);
      }),
  );
});
