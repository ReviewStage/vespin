import { AUTOMATION_FIRING, FIRING_HANDS_OUTSIDE_WORDS } from "@repo/features/automation-wire";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { AGENT_SANDBOX_STATE, agentSandboxTable } from "../schemas/agent-sandbox.js";
import { automationRun } from "../schemas/automation.js";
import { origin, originLink } from "../schemas/origin.js";
import { runnerLine } from "../schemas/runner-line.js";

type RetentionEffect = Effect.Effect<number, StoreFailure, DatabaseServices>;

const BatchSchema = Schema.Struct({ before: Schema.Date, limit: Schema.Int });

const CountSchema = Schema.Struct({ rows: Schema.Number });

const ROWS = { rows: sql<number>`count(*)::int` };

const OUTSIDE_FIRINGS = Object.values(AUTOMATION_FIRING).filter(
  (kind) => FIRING_HANDS_OUTSIDE_WORDS[kind],
);

const newerRun = alias(automationRun, "newer_run");

function counted(rows: readonly (typeof CountSchema.Type)[]): number {
  return rows.reduce((total, row) => total + row.rows, 0);
}

function agentArchivedBy(before: Date): SQL | undefined {
  return and(eq(agentTable.id, runnerLine.agentId), lte(agentTable.archivedAt, before));
}

function sandboxReleasedBy(before: Date): SQL | undefined {
  return and(
    eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.RELEASED),
    lte(agentSandboxTable.usedAt, before),
    or(isNull(agentSandboxTable.bootingSince), lte(agentSandboxTable.bootingSince, before)),
    isNull(agentSandboxTable.deletePendingSince),
  );
}

const newestOfItsAutomation = eq(
  automationRun.id,
  sql`(${queryBuilder
    .select({ id: newerRun.id })
    .from(newerRun)
    .where(eq(newerRun.automationId, automationRun.automationId))
    .orderBy(desc(newerRun.firedAt), desc(newerRun.id))
    .limit(1)})`,
);

const startedStandingAgent = exists(
  queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(eq(agentTable.automationRunId, automationRun.id)),
);

const handedAgentOutsideWords = and(
  or(isNotNull(automationRun.agentId), isNotNull(automationRun.claimedAgentId)),
  inArray(sql<string>`${automationRun.firing} ->> 'kind'`, OUTSIDE_FIRINGS),
);

const originOfStandingWork = exists(
  queryBuilder
    .select({ id: originLink.id })
    .from(origin)
    .innerJoin(originLink, eq(originLink.originId, origin.id))
    .where(
      and(
        eq(origin.automationRunId, automationRun.id),
        or(isNull(originLink.automationRunId), ne(originLink.automationRunId, automationRun.id)),
      ),
    ),
);

function runUnusedSince(before: Date): SQL | undefined {
  return and(
    lte(automationRun.settledAt, before),
    isNull(automationRun.taskId),
    not(newestOfItsAutomation),
    not(startedStandingAgent),
    sql`(${handedAgentOutsideWords}) is not true`,
    not(originOfStandingWork),
  );
}

const countRunnerLines = SqlSchema.findAll({
  Request: Schema.Date,
  Result: CountSchema,
  execute: (before) =>
    Database.use((db) =>
      db.select(ROWS).from(runnerLine).innerJoin(agentTable, agentArchivedBy(before)),
    ),
});

const deleteRunnerLines = SqlSchema.findAll({
  Request: BatchSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ before, limit }) =>
    Database.use((db) =>
      db
        .delete(runnerLine)
        .where(
          inArray(
            runnerLine.id,
            queryBuilder
              .select({ id: runnerLine.id })
              .from(runnerLine)
              .innerJoin(agentTable, agentArchivedBy(before))
              .limit(limit),
          ),
        )
        .returning({ id: runnerLine.id }),
    ),
});

const countSandboxes = SqlSchema.findAll({
  Request: Schema.Date,
  Result: CountSchema,
  execute: (before) =>
    Database.use((db) => db.select(ROWS).from(agentSandboxTable).where(sandboxReleasedBy(before))),
});

const deleteSandboxes = SqlSchema.findAll({
  Request: BatchSchema,
  Result: Schema.Struct({ sandboxName: Schema.String }),
  execute: ({ before, limit }) =>
    Database.use((db) =>
      db
        .delete(agentSandboxTable)
        .where(
          and(
            inArray(
              agentSandboxTable.sandboxName,
              queryBuilder
                .select({ sandboxName: agentSandboxTable.sandboxName })
                .from(agentSandboxTable)
                .where(sandboxReleasedBy(before))
                .orderBy(asc(agentSandboxTable.usedAt))
                .limit(limit),
            ),
            sandboxReleasedBy(before),
          ),
        )
        .returning({ sandboxName: agentSandboxTable.sandboxName }),
    ),
});

const countRuns = SqlSchema.findAll({
  Request: Schema.Date,
  Result: CountSchema,
  execute: (before) =>
    Database.use((db) => db.select(ROWS).from(automationRun).where(runUnusedSince(before))),
});

const deleteRuns = SqlSchema.findAll({
  Request: BatchSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ before, limit }) =>
    Database.use((db) =>
      db
        .delete(automationRun)
        .where(
          inArray(
            automationRun.id,
            queryBuilder
              .select({ id: automationRun.id })
              .from(automationRun)
              .where(runUnusedSince(before))
              .orderBy(asc(automationRun.settledAt))
              .limit(limit),
          ),
        )
        .returning({ id: automationRun.id }),
    ),
});

export function countRunnerLinesOfArchivedAgents(archivedBefore: Date): RetentionEffect {
  return Effect.map(countRunnerLines(archivedBefore), counted);
}

export function deleteRunnerLinesOfArchivedAgents(
  archivedBefore: Date,
  limit: number,
): RetentionEffect {
  return Effect.map(deleteRunnerLines({ before: archivedBefore, limit }), (rows) => rows.length);
}

export function countReleasedAgentSandboxes(usedBefore: Date): RetentionEffect {
  return Effect.map(countSandboxes(usedBefore), counted);
}

export function deleteReleasedAgentSandboxes(usedBefore: Date, limit: number): RetentionEffect {
  return Effect.map(deleteSandboxes({ before: usedBefore, limit }), (rows) => rows.length);
}

export function countUnusedAutomationRuns(settledBefore: Date): RetentionEffect {
  return Effect.map(countRuns(settledBefore), counted);
}

export function deleteUnusedAutomationRuns(settledBefore: Date, limit: number): RetentionEffect {
  return Effect.map(deleteRuns({ before: settledBefore, limit }), (rows) => rows.length);
}
