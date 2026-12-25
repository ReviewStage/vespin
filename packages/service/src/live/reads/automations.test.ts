import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  attachRunAgent,
  claimAutomationRun,
  createAutomation,
  dailyAutomationRuns,
  listAutomationRuns,
  recordAutomationRun,
} from "@repo/database/models/automation-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { member, organization, user } from "@repo/database/schemas/auth";
import { automation as automationTable } from "@repo/database/schemas/automation";
import { messages, turns } from "@repo/database/schemas/storage";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openManagerAgent,
  openRunningTurn,
} from "@repo/database/testing";
import { ADMIN_METRICS_SCOPE, ADMIN_METRICS_WINDOW } from "@repo/features/admin-wire";
import {
  AUTOMATION_RUN_STANDING,
  automationRunStanding,
} from "@repo/features/automation-list-model";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATION_WORKSPACE_RUNS_READ,
  AUTOMATIONS_READ,
  automationRunsOfLiveRows,
  automationSummaryOf,
  automationWorkspaceRunsOfLiveRows,
} from "@repo/features/automation-live";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationScope,
} from "@repo/features/automation-wire";
import {
  CARRY_ON_REASON,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { readAdminReliabilitySource } from "../../admin/admin-reliability-queries.js";
import { carryOnKey } from "../../agents/coder-host/carry-on.js";
import { TURN_FAILURE } from "../../core.js";
import { automationRunsRead, automationsRead, automationWorkspaceRunsRead } from "./automations.js";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const openWorkspace = (...members: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = randomUUID();
    const now = yield* DateTime.nowAsDate;
    yield* db
      .insert(organization)
      .values({ id, name: "Test Workspace", slug: `workspace-${id}`, createdAt: now });

    for (const userId of members) {
      yield* db
        .insert(member)
        .values({ id: randomUUID(), organizationId: id, userId, role: "member", createdAt: now });
    }

    return id;
  });

const ranOnce = (
  userId: string,
  organizationId: string,
  name: string,
  scope: AutomationScope,
  firedAt: Date,
) =>
  Effect.gen(function* () {
    const made = Option.getOrThrow(
      yield* createAutomation(userId, {
        organizationId,
        repositories: ["acme/api"],
        name,
        trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Find and fix one flaky test." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
        scope,
      }),
    );

    yield* recordAutomationRun(made, {
      dedupeKey: randomUUID(),
      firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: firedAt.getTime() },
      firedAt,
    });
  });

interface Conversing {
  readonly userId: string;
  readonly conversationId: string;
}

let seq = 0;

const settledTurn = (on: Conversing) =>
  Effect.gen(function* () {
    const at = new Date(0);

    const [turn] = yield* Database.use((db) =>
      db
        .insert(turns)
        .values({
          ...on,
          origin: TURN_ORIGIN.TYPED,
          status: TURN_STATUS.SETTLED,
          queuedAt: at,
          startedAt: at,
          settledAt: at,
        })
        .returning({ id: turns.id }),
    );

    if (turn === undefined) return yield* Effect.die("the turn was not written");

    return turn.id;
  });

const failedTurn = (on: Conversing) =>
  Effect.gen(function* () {
    const at = new Date(0);

    const [turn] = yield* Database.use((db) =>
      db
        .insert(turns)
        .values({
          ...on,
          origin: TURN_ORIGIN.TYPED,
          status: TURN_STATUS.FAILED,
          failure: TURN_FAILURE.RUNNER_LOST,
          queuedAt: at,
          startedAt: at,
          settledAt: at,
        })
        .returning({ id: turns.id }),
    );

    if (turn === undefined) return yield* Effect.die("the turn was not written");

    return turn.id;
  });

const sentCarryOnLine = (on: Conversing, cutOffTurnId: string, turnId: string) =>
  Effect.gen(function* () {
    seq += 1;
    const at = new Date(seq * 1_000);

    yield* Database.use((db) =>
      db.insert(messages).values({
        ...on,
        seq: 100_000 + seq,
        turnId,
        clientId: sentLineId(carryOnKey(cutOffTurnId)),
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: "Carry on." }],
        metadata: { channel: MESSAGE_CHANNEL.CARRY_ON, reason: CARRY_ON_REASON.RUNNER_LOST },
        placedAt: at,
        finishedAt: at,
        sender: MESSAGE_SENDER.APP,
      }),
    );
  });

const sentRunLine = (on: Conversing, runId: string, turnId: string | null) =>
  Effect.gen(function* () {
    seq += 1;
    const at = new Date(seq * 1_000);

    yield* Database.use((db) =>
      db.insert(messages).values({
        ...on,
        seq: 100_000 + seq,
        turnId,
        clientId: sentLineId(runId),
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: "Sweep the inbox." }],
        metadata: { channel: MESSAGE_CHANNEL.AUTOMATION },
        placedAt: at,
        finishedAt: at,
        sender: MESSAGE_SENDER.AUTOMATION,
        senderName: "Inbox sweep",
      }),
    );
  });

const runHandedToManager = Effect.gen(function* () {
  const reader = yield* openAccount;
  const workspace = yield* openWorkspace(reader);
  const manager = yield* openManagerAgent(reader, workspace);

  const made = Option.getOrThrow(
    yield* createAutomation(reader, {
      organizationId: workspace,
      name: "Inbox sweep",
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep the inbox." },
      guards: AUTOMATION_DEFAULT_GUARDS,
      nextRunAt: null,
      webhookSecretHash: null,
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: manager.id },
    }),
  );

  const run = Option.getOrThrow(
    yield* recordAutomationRun(made, {
      dedupeKey: randomUUID(),
      firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
      firedAt: new Date(1_000),
    }),
  );

  yield* attachRunAgent(run.id, manager.id);

  return {
    reader,
    workspace,
    automation: made,
    managerId: manager.id,
    runId: run.id,
    on: { userId: reader, conversationId: manager.conversationId },
  };
});

const childOfRun = (userId: string, workspace: string, runId: string) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(userId, workspace);

    const originId = yield* recordOrigin({
      source: { kind: ORIGIN_KIND.AUTOMATION_RUN, runId },
      requesterUserId: null,
    });

    yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId }, [
      { originId, how: ORIGIN_LINK_HOW.INHERITED },
    ]);

    const [row] = yield* Database.use((db) =>
      db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    );

    if (row === undefined) return yield* Effect.die("the child agent just written is gone");

    return { userId, conversationId: row.conversationId };
  });

const lastRunStanding = (reader: string, workspace: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const { automations } = Option.getOrThrow(
      automationsRead.statements({ userId: reader, workspaceId: workspace }),
    );

    const rows = yield* Schema.decodeUnknownEffect(AUTOMATIONS_READ.rows)({
      automations: yield* sql.unsafe(automations.sql, [...automations.params]),
    });

    const [only] = rows.automations.map((row) => automationSummaryOf(row, 5_000));

    return automationRunStanding(only?.lastRun ?? null);
  });

it.layer(getTestDB())("an automation run handed to a Manager", (it) => {
  it.effect("rests while the Manager answers a chat line after the run's own turn settled", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      yield* sentRunLine(on, runId, yield* settledTurn(on));
      yield* openRunningTurn(on, [{ member: reader }]);

      assert.equal(yield* lastRunStanding(reader, workspace), AUTOMATION_RUN_STANDING.REST);
    }),
  );

  it.effect("works while the turn that took the run's line runs", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      yield* sentRunLine(on, runId, yield* openRunningTurn(on, []));

      assert.equal(yield* lastRunStanding(reader, workspace), AUTOMATION_RUN_STANDING.WORKING);
    }),
  );

  it.effect("works while the run's line waits behind the Manager's running chat turn", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      yield* openRunningTurn(on, [{ member: reader }]);
      yield* sentRunLine(on, runId, null);

      assert.equal(yield* lastRunStanding(reader, workspace), AUTOMATION_RUN_STANDING.WORKING);
    }),
  );

  it.effect("works while an agent the run started runs, after its own turn settled", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      yield* sentRunLine(on, runId, yield* settledTurn(on));
      yield* openRunningTurn(yield* childOfRun(reader, workspace, runId), []);

      assert.equal(yield* lastRunStanding(reader, workspace), AUTOMATION_RUN_STANDING.WORKING);
    }),
  );

  it.effect("works while a child runs though the run's own turn was asked to stop", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      const own = yield* openRunningTurn(on, []);
      yield* sentRunLine(on, runId, own);
      yield* Database.use((db) =>
        db
          .update(turns)
          .set({ cancelRequestedAt: new Date(0) })
          .where(eq(turns.id, own)),
      );
      yield* openRunningTurn(yield* childOfRun(reader, workspace, runId), []);

      assert.equal(yield* lastRunStanding(reader, workspace), AUTOMATION_RUN_STANDING.WORKING);
    }),
  );

  it.effect("rests for a reader who cannot see the running agent the run started", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      yield* sentRunLine(on, runId, yield* settledTurn(on));
      const stranger = yield* openAccount;
      const elsewhere = yield* openWorkspace(stranger);
      yield* openRunningTurn(yield* childOfRun(stranger, elsewhere, runId), []);

      assert.equal(yield* lastRunStanding(reader, workspace), AUTOMATION_RUN_STANDING.REST);
    }),
  );

  it.effect("rests when a cut-off turn was recovered by carry-on", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      const cutOff = yield* failedTurn(on);
      yield* sentRunLine(on, runId, cutOff);
      yield* sentCarryOnLine(on, cutOff, yield* settledTurn(on));

      expect(yield* lastRunStanding(reader, workspace)).toBe(AUTOMATION_RUN_STANDING.REST);
      expect(yield* workspaceRunStandings(reader, workspace)).toEqual([
        AUTOMATION_RUN_STANDING.REST,
      ]);
    }),
  );

  it.effect("works while a carry-on turn runs after the run's turn was cut off", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      const cutOff = yield* failedTurn(on);
      yield* sentRunLine(on, runId, cutOff);
      yield* sentCarryOnLine(on, cutOff, yield* openRunningTurn(on, []));

      expect(yield* lastRunStanding(reader, workspace)).toBe(AUTOMATION_RUN_STANDING.WORKING);
    }),
  );

  it.effect("fails when the carry-on turn also failed without another carry-on", () =>
    Effect.gen(function* () {
      const { reader, workspace, runId, on } = yield* runHandedToManager;
      const first = yield* failedTurn(on);
      yield* sentRunLine(on, runId, first);
      const second = yield* failedTurn(on);
      yield* sentCarryOnLine(on, first, second);

      expect(yield* lastRunStanding(reader, workspace)).toBe(AUTOMATION_RUN_STANDING.FAILED);
    }),
  );
});

const workspaceRunStandings = (reader: string, workspace: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const { runs } = Option.getOrThrow(
      automationWorkspaceRunsRead.statements({ userId: reader, workspaceId: workspace }),
    );

    const rows = yield* Schema.decodeUnknownEffect(AUTOMATION_WORKSPACE_RUNS_READ.rows)({
      runs: yield* sql.unsafe(runs.sql, [...runs.params]),
    });

    return automationWorkspaceRunsOfLiveRows(rows, 5_000).map(automationRunStanding);
  });

it.layer(getTestDB())("an automation's run history", (it) => {
  it.effect(
    "an older run on the same Manager works while an agent it started runs, though the newer run's turn settled",
    () =>
      Effect.gen(function* () {
        const { reader, workspace, automation, managerId, runId, on } = yield* runHandedToManager;
        yield* sentRunLine(on, runId, yield* settledTurn(on));
        yield* openRunningTurn(yield* childOfRun(reader, workspace, runId), []);

        const newer = Option.getOrThrow(
          yield* recordAutomationRun(automation, {
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 2_000 },
            firedAt: new Date(2_000),
          }),
        );

        yield* attachRunAgent(newer.id, managerId);
        yield* sentRunLine(on, newer.id, yield* settledTurn(on));

        assert.deepEqual(yield* workspaceRunStandings(reader, workspace), [
          AUTOMATION_RUN_STANDING.REST,
          AUTOMATION_RUN_STANDING.WORKING,
        ]);
      }),
  );
});

it.layer(getTestDB())("the automations' live reads", (it) => {
  it.effect(
    "a workspace's runs hold its shared automations' and the account's own, newest first, a teammate's personal one among them, and no other workspace's",
    () =>
      Effect.gen(function* () {
        const reader = yield* openAccount;
        const teammate = yield* openAccount;
        const workspace = yield* openWorkspace(reader, teammate);
        const elsewhere = yield* openWorkspace(reader);
        yield* ranOnce(reader, workspace, "Mine", AUTOMATION_SCOPE.PERSONAL, new Date(1_000));
        yield* ranOnce(teammate, workspace, "Shared", AUTOMATION_SCOPE.WORKSPACE, new Date(2_000));
        yield* ranOnce(
          teammate,
          workspace,
          "Teammate's own",
          AUTOMATION_SCOPE.PERSONAL,
          new Date(3_000),
        );
        yield* ranOnce(reader, elsewhere, "Elsewhere", AUTOMATION_SCOPE.PERSONAL, new Date(4_000));

        const sql = yield* SqlClient.SqlClient;

        const { runs } = Option.getOrThrow(
          automationWorkspaceRunsRead.statements({ userId: reader, workspaceId: workspace }),
        );

        const rows = yield* Schema.decodeUnknownEffect(AUTOMATION_WORKSPACE_RUNS_READ.rows)({
          runs: yield* sql.unsafe(runs.sql, [...runs.params]),
        });

        assert.deepEqual(
          automationWorkspaceRunsOfLiveRows(rows, 5_000).map((run) => run.automation.name),
          ["Teammate's own", "Shared", "Mine"],
        );
      }),
  );
  it.effect(
    "an automation still reads slackDelivery false, which released clients require, though its stored column is true",
    () =>
      Effect.gen(function* () {
        const reader = yield* openAccount;
        const workspace = yield* openWorkspace(reader);
        yield* ranOnce(reader, workspace, "Legacy", AUTOMATION_SCOPE.PERSONAL, new Date(1_000));

        yield* Database.use((db) =>
          db
            .update(automationTable)
            .set({ slackDelivery: true })
            .where(eq(automationTable.organizationId, workspace)),
        );

        const sql = yield* SqlClient.SqlClient;

        const { automations } = Option.getOrThrow(
          automationsRead.statements({ userId: reader, workspaceId: workspace }),
        );

        const rows = yield* Schema.decodeUnknownEffect(AUTOMATIONS_READ.rows)({
          automations: yield* sql.unsafe(automations.sql, [...automations.params]),
        });

        assert.deepEqual(
          rows.automations.map((row) => row.slackDelivery),
          [false],
        );
      }),
  );

  it.effect(
    "omits a run's agent details from all three automation live reads when the reader cannot see that agent",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspace = yield* openWorkspace(owner, teammate);

        const chief = yield* openChiefOfStaff(owner, workspace);

        const made = Option.getOrThrow(
          yield* createAutomation(owner, {
            organizationId: workspace,
            repositories: ["acme/api"],
            name: "Private brief",
            trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
            action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Summarize inbox." },
            guards: AUTOMATION_DEFAULT_GUARDS,
            nextRunAt: null,
            webhookSecretHash: null,
            scope: AUTOMATION_SCOPE.PERSONAL,
            target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: chief.id },
            archiveSuccessful: false,
            runsOn: null,
          }),
        );

        const run = Option.getOrThrow(
          yield* recordAutomationRun(made, {
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
            firedAt: new Date(1_000),
          }),
        );

        yield* attachRunAgent(run.id, chief.id);
        const sql = yield* SqlClient.SqlClient;

        const readAs = (userId: string) =>
          Effect.gen(function* () {
            const listStmt = Option.getOrThrow(
              automationsRead.statements({ userId, workspaceId: workspace }),
            ).automations;

            const listRows = yield* Schema.decodeUnknownEffect(AUTOMATIONS_READ.rows)({
              automations: yield* sql.unsafe(listStmt.sql, [...listStmt.params]),
            });

            const wsRunsStmt = Option.getOrThrow(
              automationWorkspaceRunsRead.statements({ userId, workspaceId: workspace }),
            ).runs;

            const wsRunsRows = yield* Schema.decodeUnknownEffect(
              AUTOMATION_WORKSPACE_RUNS_READ.rows,
            )({
              runs: yield* sql.unsafe(wsRunsStmt.sql, [...wsRunsStmt.params]),
            });

            const runsStmt = Option.getOrThrow(
              automationRunsRead.statements({ userId, id: made.id, workspaceId: workspace }),
            ).runs;

            const runsRows = yield* Schema.decodeUnknownEffect(AUTOMATION_RUNS_READ.rows)({
              runs: yield* sql.unsafe(runsStmt.sql, [...runsStmt.params]),
            });

            return {
              listAgent:
                listRows.automations.map((row) => automationSummaryOf(row, 5_000))[0]?.lastRun
                  ?.agent ?? null,
              workspaceRunAgent:
                automationWorkspaceRunsOfLiveRows(wsRunsRows, 5_000)[0]?.agent ?? null,
              runAgent: automationRunsOfLiveRows(runsRows, 5_000)[0]?.agent ?? null,
            };
          });

        const ownerView = yield* readAs(owner);
        expect(ownerView.listAgent?.id).toBe(chief.id);
        expect(ownerView.workspaceRunAgent?.id).toBe(chief.id);
        expect(ownerView.runAgent?.id).toBe(chief.id);

        const teammateView = yield* readAs(teammate);
        expect(teammateView.listAgent).toBeNull();
        expect(teammateView.workspaceRunAgent).toBeNull();
        expect(teammateView.runAgent).toBeNull();
      }),
  );

  it.effect("a claimed run reads as queued and unsettled until its agent is attached", () =>
    Effect.gen(function* () {
      const reader = yield* openAccount;
      const workspace = yield* openWorkspace(reader);
      const manager = yield* openManagerAgent(reader, workspace);

      const made = Option.getOrThrow(
        yield* createAutomation(reader, {
          organizationId: workspace,
          name: "Inbox sweep",
          trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep the inbox." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: null,
          webhookSecretHash: null,
        }),
      );

      const run = Option.getOrThrow(
        yield* recordAutomationRun(made, {
          dedupeKey: randomUUID(),
          firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
          firedAt: new Date(1_000),
        }),
      );

      const sql = yield* SqlClient.SqlClient;

      const served = Effect.gen(function* () {
        const key = { userId: reader, workspaceId: workspace };
        const list = Option.getOrThrow(automationsRead.statements(key)).automations;
        const workspaceRuns = Option.getOrThrow(automationWorkspaceRunsRead.statements(key)).runs;
        const runs = Option.getOrThrow(automationRunsRead.statements({ ...key, id: made.id })).runs;

        const listRows = yield* Schema.decodeUnknownEffect(AUTOMATIONS_READ.rows)({
          automations: yield* sql.unsafe(list.sql, [...list.params]),
        });

        const workspaceRows = yield* Schema.decodeUnknownEffect(
          AUTOMATION_WORKSPACE_RUNS_READ.rows,
        )({ runs: yield* sql.unsafe(workspaceRuns.sql, [...workspaceRuns.params]) });

        const runRows = yield* Schema.decodeUnknownEffect(AUTOMATION_RUNS_READ.rows)({
          runs: yield* sql.unsafe(runs.sql, [...runs.params]),
        });

        const reads = [
          listRows.automations.map((row) => automationSummaryOf(row, 5_000))[0]?.lastRun,
          automationWorkspaceRunsOfLiveRows(workspaceRows, 5_000)[0],
          automationRunsOfLiveRows(runRows, 5_000)[0],
          (yield* listAutomationRuns(reader, made.id))[0],
        ];

        return reads.map((read) => ({ status: read?.status, settled: read?.settledAt !== null }));
      });

      const daily = dailyAutomationRuns(reader, made.id, new Date(0), new Date(86_400_000));

      const adminTotal = Effect.gen(function* () {
        const { daily: counted } = yield* readAdminReliabilitySource({
          now: yield* Clock.currentTimeMillis,
          scope: ADMIN_METRICS_SCOPE.ALL,
          windowDays: ADMIN_METRICS_WINDOW.WEEK,
          integrations: [],
        });

        return [...counted.automationRuns.values()].reduce((sum, { total }) => sum + total, 0);
      });

      const settledBefore = yield* adminTotal;
      yield* claimAutomationRun(run.id);

      expect(yield* adminTotal).toBe(settledBefore);
      expect(yield* served).toEqual(
        Array.from({ length: 4 }, () => ({ status: AUTOMATION_RUN_STATUS.QUEUED, settled: false })),
      );
      expect(yield* daily).toEqual([
        { day: "1970-01-01", succeeded: 0, failed: 0, skipped: 0, inProgress: 1 },
      ]);

      yield* attachRunAgent(run.id, manager.id);

      expect(yield* served).toEqual(
        Array.from({ length: 4 }, () => ({ status: AUTOMATION_RUN_STATUS.STARTED, settled: true })),
      );
      expect(yield* adminTotal).toBe(settledBefore + 1);
    }),
  );
});
