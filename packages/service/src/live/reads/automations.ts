import { queryBuilder } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { AGENT_BRIEF_OF_ROW } from "@repo/database/models/agent-store";
import {
  AUTOMATION_COLUMNS,
  readAutomation,
  servedRunSettledAt,
  servedRunStatus,
} from "@repo/database/models/automation-store";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { automation, automationRun } from "@repo/database/schemas/automation";
import { origin, originLink } from "@repo/database/schemas/origin";
import { messages, turns } from "@repo/database/schemas/storage";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentBootSync,
  agentSync,
  automationRunSync,
  conversationsSync,
  messagesSync,
  originLinkSync,
  taskSync,
  turnsSync,
} from "@repo/database/sync/tables";
import type { AgentFailure } from "@repo/features/agent-wire";
import {
  AUTOMATION_RUNS_READ,
  AUTOMATION_WORKSPACE_RUNS_READ,
  AUTOMATIONS_READ,
  automationSummaryOf,
} from "@repo/features/automation-live";
import { AUTOMATION_BOUNDS, type AutomationRunStatus } from "@repo/features/automation-wire";
import { hostedOperations } from "@repo/features/contract";
import { MESSAGE_CHANNEL, TURN_UNFINISHED } from "@repo/wire";
import { HOST_MINTED_ID_NAMESPACE, SENT_KIND } from "@repo/wire/host-ids";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { CARRY_ON } from "../../agents/coder-host/carry-on.js";
import { failureWordOf } from "../../agents/coder-host/status.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { sessionEndedOf } from "../agent-standing.js";
import { bindLiveRead, liveRowsStatement, outerJoined, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { serve } from "../serve.js";

export const AUTOMATION_RUNS_HELD = AUTOMATION_BOUNDS.RUNS_PAGE;

const AUTOMATION_WORKSPACE_RUNS_HELD = AUTOMATION_BOUNDS.WORKSPACE_RUNS_PAGE;

const LIVE_NO_TASK = sql<null>`null::text`;

const AUTOMATION_READS = [
  automationRunSync,
  agentSync,
  agentBootSync,
  turnsSync,
  messagesSync,
  conversationsSync,
  taskSync,
  originLinkSync,
];

const runChild = alias(agentTable, "run_child");

const openTurn = (status: SQLWrapper) =>
  sql`${status} in (${sql.join(
    TURN_UNFINISHED.map((each) => sql`${each}`),
    sql`, `,
  )})`;

function sentLineIdOf(clientKey: SQLWrapper): SQL<string> {
  const named = sql`decode(${HOST_MINTED_ID_NAMESPACE.replaceAll("-", "")}, 'hex') || convert_to('[' || to_json(${SENT_KIND}::text)::text || ',' || to_json(${clientKey}::text)::text || ']', 'UTF8')`;

  return sql<string>`(select encode(set_byte(set_byte(digest.bytes, 6, (get_byte(digest.bytes, 6) & 15) | 128), 8, (get_byte(digest.bytes, 8) & 63) | 128), 'hex')::uuid::text from (select substring(sha256(${named}) from 1 for 16) as bytes) as digest)`;
}

function carryOnKeyOf(turnId: SQLWrapper): SQL<string> {
  return sql`'[' || to_json(${MESSAGE_CHANNEL.CARRY_ON}::text)::text || ',' || to_json(${turnId}::text)::text || ']'`;
}

function latestTurnIdIn(name: string, conversationId: SQLWrapper) {
  const table = alias(turns, name);

  return queryBuilder
    .select({ id: table.id })
    .from(table)
    .where(eq(table.conversationId, sql`${conversationId}`))
    .orderBy(desc(table.queuedAt), desc(table.id))
    .limit(1);
}

function runTurnOf(userId: string, runId: SQLWrapper, name: string) {
  const runLine = and(
    eq(messages.conversationId, agentTable.conversationId),
    eq(messages.clientId, sentLineIdOf(runId)),
  );

  const lineTurn = sql`with recursive carry_chain(turn_id, depth) as (
    select coalesce(${messages.turnId}, ${messages.awaitsTurnId}), 0
    from ${messages}
    where ${runLine}
    union all
    select coalesce(next_line.turn_id, next_line.awaits_turn_id), carry_chain.depth + 1
    from carry_chain
    inner join ${messages} as next_line
      on next_line.conversation_id = ${agentTable.conversationId}
      and next_line.client_id = ${sentLineIdOf(carryOnKeyOf(sql`carry_chain.turn_id`))}
    where carry_chain.turn_id is not null and carry_chain.depth < ${CARRY_ON.LIMIT}
  )
  select turn_id from carry_chain where turn_id is not null order by depth desc limit 1`;

  const visibleAgents = queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(agentVisibleTo(userId));

  const childTurns = queryBuilder
    .select({ id: sql`(${latestTurnIdIn("child_turn", runChild.conversationId)})` })
    .from(origin)
    .innerJoin(originLink, eq(originLink.originId, origin.id))
    .innerJoin(runChild, eq(runChild.id, originLink.agentId))
    .where(
      and(
        eq(origin.automationRunId, sql`${runId}`),
        ne(runChild.id, agentTable.id),
        inArray(runChild.id, visibleAgents),
      ),
    );

  const ownTurn = sql`coalesce((${lineTurn}), (${latestTurnIdIn("agent_turn", agentTable.conversationId)}))`;
  const ownConversation = eq(turns.conversationId, agentTable.conversationId);
  const working = sql`(${openTurn(turns.status)} and ${isNull(turns.cancelRequestedAt)})`;

  return queryBuilder
    .select({
      id: turns.id,
      status: turns.status,
      failure: turns.failure,
      failureDetail: turns.failureDetail,
      cancelRequestedAt: turns.cancelRequestedAt,
      queuedAt: turns.queuedAt,
      startedAt: turns.startedAt,
      settledAt: turns.settledAt,
      leaseUntil: turns.leaseUntil,
      waitsUntil: turns.waitsUntil,
      waitsOnCap: turns.waitsOnCap,
      waitsOnDevice: turns.waitsOnDevice,
    })
    .from(turns)
    .where(
      and(
        sql`${turns.id} = any(array_append(array(${childTurns}), ${ownTurn}))`,
        or(and(ownConversation, eq(turns.id, ownTurn)), working),
      ),
    )
    .orderBy(desc(working), desc(ownConversation), desc(turns.queuedAt), desc(turns.id))
    .limit(1)
    .as(name);
}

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

function runAgentColumns(userId: string, latest: ReturnType<typeof runTurnOf>) {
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

export const automationsServed = serve(
  hostedOperations["automations.list"],
  AUTOMATIONS_READ,
  (db, { userId, input: { workspaceId, taskId } }) => {
    const lastRun = queryBuilder
      .select({
        id: automationRun.id,
        firing: automationRun.firing,
        status: automationRun.status,
        reason: automationRun.reason,
        agentId: automationRun.agentId,
        firedAt: automationRun.firedAt,
        settledAt: automationRun.settledAt,
        claimedAt: automationRun.claimedAt,
      })
      .from(automationRun)
      .where(eq(automationRun.automationId, automation.id))
      .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
      .limit(1)
      .as("last_run");

    const latest = runTurnOf(userId, lastRun.id, "run_turn");

    const {
      nextRunAt,
      createdAt,
      updatedAt,
      privateManagerId: _side,
      ...columns
    } = AUTOMATION_COLUMNS;

    const own = {
      columns: {
        ...columns,
        organizationId: sql<string | null>`${automation.organizationId}`,
        taskId: LIVE_NO_TASK,
        taskName: LIVE_NO_TASK,
        taskRepository: LIVE_NO_TASK,
        mine: sql<boolean>`${eq(automation.userId, userId)}`,
        slackDelivery: sql<boolean>`false`,
      },
      instants: { nextRunAt, createdAt, updatedAt },
    };

    const run = {
      columns: {
        runId: outerJoined(lastRun.id),
        runFiring: outerJoined(lastRun.firing),
        runStatus: sql<AutomationRunStatus | null>`${servedRunStatus(lastRun)}`,
        runReason: lastRun.reason,
      },
      instants: {
        runFiredAt: outerJoined(lastRun.firedAt),
        runSettledAt: servedRunSettledAt(lastRun),
      },
    };

    const agent = runAgentColumns(userId, latest);

    const listed = and(
      workspaceId === undefined ? undefined : eq(automation.organizationId, workspaceId),
      taskId === undefined ? undefined : sql`false`,
    );

    return (ordered) => ({
      automations: liveRowsStatement(
        AUTOMATIONS_READ.parts.automations,
        {
          ordered,
          columns: { ...own.columns, ...run.columns, ...agent.columns },
          instants: { ...own.instants, ...run.instants, ...agent.instants },
        },
        (selection) =>
          db
            .selectAutomations(inGroupOrder(selection, [own, run, agent]), listed)
            .leftJoinLateral(lastRun, sql`true`)
            .leftJoin(agentTable, and(eq(agentTable.id, lastRun.agentId), agentVisibleTo(userId)))
            .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
            .leftJoinLateral(latest, sql`true`),
      ),
    });
  },
  {
    scope: { of: LIVE_SCOPE.AUTOMATIONS },
    reads: AUTOMATION_READS,
    look: QUIET_LOOK,
    topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]],
    admit: ({ workspaceId }) =>
      workspaceId === "" ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST) : Effect.void,
    input: ({ workspaceId }) => ({ workspaceId }),
    answer: ({ automations }, now) =>
      Effect.succeed({ automations: automations.map((row) => automationSummaryOf(row, now)) }),
  },
);

export const automationsRead = automationsServed.live;

export const automationWorkspaceRunsRead = bindLiveRead(AUTOMATION_WORKSPACE_RUNS_READ, {
  scope: { of: LIVE_SCOPE.AUTOMATIONS },
  reads: AUTOMATION_READS,
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]],
  statements: ({ userId, workspaceId }, reached) => {
    const readable = and(reached, eq(automation.organizationId, workspaceId));

    const newest = queryBuilder
      .select({ id: automationRun.id })
      .from(automationRun)
      .innerJoin(automation, eq(automation.id, automationRun.automationId))
      .where(readable)
      .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
      .limit(AUTOMATION_WORKSPACE_RUNS_HELD);

    const latest = runTurnOf(userId, automationRun.id, "run_turn");

    const own = {
      columns: {
        id: automationRun.id,
        firing: automationRun.firing,
        status: servedRunStatus(automationRun),
        reason: automationRun.reason,
        automationId: automation.id,
        automationName: automation.name,
      },
      instants: { firedAt: automationRun.firedAt, settledAt: servedRunSettledAt(automationRun) },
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
            .leftJoin(
              agentTable,
              and(eq(agentTable.id, automationRun.agentId), agentVisibleTo(userId)),
            )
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
  scope: { of: LIVE_SCOPE.AUTOMATIONS },
  reads: AUTOMATION_READS,
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]],
  statements: ({ userId, id }, reached) => {
    const newest = queryBuilder
      .select({ id: automationRun.id })
      .from(automationRun)
      .where(eq(automationRun.automationId, id))
      .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
      .limit(AUTOMATION_RUNS_HELD);

    const latest = runTurnOf(userId, automationRun.id, "run_turn");

    const own = {
      columns: {
        id: automationRun.id,
        firing: automationRun.firing,
        status: servedRunStatus(automationRun),
        reason: automationRun.reason,
      },
      instants: { firedAt: automationRun.firedAt, settledAt: servedRunSettledAt(automationRun) },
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
            .leftJoin(
              agentTable,
              and(eq(agentTable.id, automationRun.agentId), agentVisibleTo(userId)),
            )
            .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
            .leftJoinLateral(latest, sql`true`)
            .where(and(eq(automation.id, id), reached, inArray(automationRun.id, newest))),
      ),
    };
  },
  serve: Effect.fnUntraced(function* ({ userId, id }) {
    const read = yield* hostedStoreOrUnavailable(readAutomation(yield* memberDb(userId), id));

    if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { workspaceId: read.value.organizationId };
  }),
});
