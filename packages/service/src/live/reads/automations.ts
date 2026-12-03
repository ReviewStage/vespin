import { queryBuilder } from "@repo/database/core/query";
import { AGENT_BRIEF_OF_ROW } from "@repo/database/models/agent-store";
import {
  AUTOMATION_COLUMNS,
  automationReadableBy,
  readAutomation,
} from "@repo/database/models/automation-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { automation, automationRun } from "@repo/database/schemas/automation";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentBootSync,
  agentSync,
  automationRunSync,
  automationSync,
  conversationsSync,
  memberSync,
  messagesSync,
  turnsSync,
} from "@repo/database/sync/tables";
import type { AgentFailure } from "@repo/features/agent-wire";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATION_WORKSPACE_RUNS_READ,
  AUTOMATIONS_READ,
} from "@repo/features/automation-live";
import { AUTOMATION_BOUNDS } from "@repo/features/automation-wire";
import { and, desc, eq, inArray, isNotNull, type SQLWrapper, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { failureWordOf } from "../../agents/coder-host/status.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { latestTurnOf, sessionEndedOf } from "../agent-standing.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";

export const AUTOMATION_RUNS_HELD = AUTOMATION_BOUNDS.RUNS_PAGE;

const AUTOMATION_WORKSPACE_RUNS_HELD = AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE;

const LIVE_NO_TASK = sql<null>`null::text`;

const AUTOMATION_READS = [
  automationSync,
  automationRunSync,
  agentSync,
  agentBootSync,
  turnsSync,
  messagesSync,
  conversationsSync,
  memberSync,
];

interface ColumnGroup {
  readonly columns: Readonly<Record<string, SQLWrapper>>;
  readonly instants: Readonly<Record<string, SQLWrapper>>;
}

function inGroupOrder<Selection extends Readonly<Record<string, unknown>>>(
  selection: Selection,
  groups: readonly ColumnGroup[],
): Selection {
  const keys = groups.flatMap((group) => [
    ...Object.keys(group.columns),
    ...Object.keys(group.instants),
  ]);

  // SAFETY: the groups name every key of the selection, which was built from them, once each.
  return Object.fromEntries(keys.map((key) => [key, selection[key]])) as Selection;
}

function runAgentColumns(userId: string, latest: ReturnType<typeof latestTurnOf>) {
  return {
    columns: {
      agentId: outerJoined(agentTable.id),
      agentTitle: agentTable.title,
      agentBrief: AGENT_BRIEF_OF_ROW,
      agentBootPhase: outerJoined(agentBootTable.phase),
      ownKey: sql<boolean | null>`${eq(agentTable.userId, userId)}`,
      turnId: outerJoined(latest.id),
      turnStatus: outerJoined(latest.status),
      cancelRequested: sql<boolean | null>`${isNotNull(latest.cancelRequestedAt)}`,
      turnSessionEnded: sessionEndedOf(latest),
      failureWord: sql<AgentFailure | null>`${failureWordOf(latest)}`,
    },
    instants: {
      agentCreatedAt: outerJoined(agentTable.createdAt),
      turnQueuedAt: outerJoined(latest.queuedAt),
      turnSettledAt: latest.settledAt,
      turnLeaseUntil: latest.leaseUntil,
      awaitingLineAt: sql<Date | null>`null::timestamptz`,
    },
  };
}

export const automationsRead = bindLiveRead(AUTOMATIONS_READ, {
  reads: AUTOMATION_READS,
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]],
  statements: ({ userId, workspaceId }) => {
    const lastRun = queryBuilder
      .select({
        id: automationRun.id,
        firing: automationRun.firing,
        status: automationRun.status,
        reason: automationRun.reason,
        agentId: automationRun.agentId,
        firedAt: automationRun.firedAt,
        settledAt: automationRun.settledAt,
      })
      .from(automationRun)
      .where(eq(automationRun.automationId, automation.id))
      .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
      .limit(1)
      .as("last_run");

    const latest = latestTurnOf(agentTable.conversationId, "latest_turn");
    const { nextRunAt, createdAt, updatedAt, ...columns } = AUTOMATION_COLUMNS;

    const own = {
      columns: {
        ...columns,
        organizationId: sql<string | null>`${automation.organizationId}`,
        taskId: LIVE_NO_TASK,
        taskName: LIVE_NO_TASK,
        taskRepository: LIVE_NO_TASK,
        mine: sql<boolean>`${eq(automation.userId, userId)}`,
      },
      instants: { nextRunAt, createdAt, updatedAt },
    };

    const run = {
      columns: {
        runId: outerJoined(lastRun.id),
        runFiring: outerJoined(lastRun.firing),
        runStatus: outerJoined(lastRun.status),
        runReason: lastRun.reason,
      },
      instants: { runFiredAt: outerJoined(lastRun.firedAt), runSettledAt: lastRun.settledAt },
    };

    const agent = runAgentColumns(userId, latest);

    return {
      automations: liveRowsStatement(
        AUTOMATIONS_READ.parts.automations,
        {
          ordered: false,
          columns: { ...own.columns, ...run.columns, ...agent.columns },
          instants: { ...own.instants, ...run.instants, ...agent.instants },
        },
        (selection) =>
          queryBuilder
            .select(inGroupOrder(selection, [own, run, agent]))
            .from(automation)
            .leftJoinLateral(lastRun, sql`true`)
            .leftJoin(agentTable, eq(agentTable.id, lastRun.agentId))
            .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
            .leftJoinLateral(latest, sql`true`)
            .where(and(automationReadableBy(userId), eq(automation.organizationId, workspaceId))),
      ),
    };
  },
  admit: ({ workspaceId }) =>
    workspaceId === "" ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST) : Effect.void,
});

export const automationWorkspaceRunsRead = bindLiveRead(AUTOMATION_WORKSPACE_RUNS_READ, {
  reads: AUTOMATION_READS,
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]],
  statements: ({ userId, workspaceId }) => {
    const readable = and(automationReadableBy(userId), eq(automation.organizationId, workspaceId));

    const newest = queryBuilder
      .select({ id: automationRun.id })
      .from(automationRun)
      .innerJoin(automation, eq(automation.id, automationRun.automationId))
      .where(readable)
      .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
      .limit(AUTOMATION_WORKSPACE_RUNS_HELD);

    const latest = latestTurnOf(agentTable.conversationId, "latest_turn");

    const own = {
      columns: {
        id: automationRun.id,
        firing: automationRun.firing,
        status: automationRun.status,
        reason: automationRun.reason,
        automationId: automation.id,
        automationName: automation.name,
      },
      instants: { firedAt: automationRun.firedAt, settledAt: automationRun.settledAt },
    };

    const agent = runAgentColumns(userId, latest);

    return {
      runs: liveRowsStatement(
        AUTOMATION_WORKSPACE_RUNS_READ.parts.runs,
        {
          ordered: false,
          columns: { ...own.columns, ...agent.columns },
          instants: { ...own.instants, ...agent.instants },
        },
        (selection) =>
          queryBuilder
            .select(inGroupOrder(selection, [own, agent]))
            .from(automationRun)
            .innerJoin(automation, eq(automation.id, automationRun.automationId))
            .leftJoin(agentTable, eq(agentTable.id, automationRun.agentId))
            .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
            .leftJoinLateral(latest, sql`true`)
            .where(and(readable, inArray(automationRun.id, newest))),
      ),
    };
  },
  admit: ({ workspaceId }) =>
    workspaceId === "" ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST) : Effect.void,
});

export const automationRunsRead = bindLiveRead(AUTOMATION_RUNS_READ, {
  reads: AUTOMATION_READS,
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]],
  statements: ({ userId, id }) => {
    const newest = queryBuilder
      .select({ id: automationRun.id })
      .from(automationRun)
      .where(eq(automationRun.automationId, id))
      .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
      .limit(AUTOMATION_RUNS_HELD);

    const latest = latestTurnOf(agentTable.conversationId, "latest_turn");

    const own = {
      columns: {
        id: automationRun.id,
        firing: automationRun.firing,
        status: automationRun.status,
        reason: automationRun.reason,
      },
      instants: { firedAt: automationRun.firedAt, settledAt: automationRun.settledAt },
    };

    const agent = runAgentColumns(userId, latest);

    return {
      runs: liveRowsStatement(
        AUTOMATION_RUNS_READ.parts.runs,
        {
          ordered: false,
          columns: { ...own.columns, ...agent.columns },
          instants: { ...own.instants, ...agent.instants },
        },
        (selection) =>
          queryBuilder
            .select(inGroupOrder(selection, [own, agent]))
            .from(automationRun)
            .innerJoin(automation, eq(automation.id, automationRun.automationId))
            .leftJoin(agentTable, eq(agentTable.id, automationRun.agentId))
            .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
            .leftJoinLateral(latest, sql`true`)
            .where(
              and(
                eq(automation.id, id),
                automationReadableBy(userId),
                inArray(automationRun.id, newest),
              ),
            ),
      ),
    };
  },
  serve: Effect.fnUntraced(function* ({ userId, id }) {
    const read = yield* hostedStoreOrUnavailable(readAutomation(userId, id));

    if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { workspaceId: read.value.organizationId };
  }),
});
