import { AGENT_KIND } from "@repo/features/agent-wire";
import { BILLING_TOKEN_SOURCE, type BillingTokenSource } from "@repo/features/billing-wire";
import { NO_OWNER } from "@repo/features/owner-wire";
import { and, asc, desc, eq, gte, lt, sql, sum } from "drizzle-orm";
import { Array as Arr, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { WorkspaceDatabase } from "../core/scoped-db.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { sandboxOwnerTable } from "../schemas/sandbox-owner.js";
import { usageChargeTable } from "../schemas/usage-charge.js";
import { USAGE_KIND, UsageFiguresSchema, usageKindSchema } from "../usage-vocabulary.js";
import { agentAutomationRunSql } from "./agent-name.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { JOINS_PRIMARY_REPOSITORY, PRIMARY_REPOSITORY } from "./primary-repository.js";
import { agentVisibleTo } from "./workspace-store.js";

const WRITE_CHUNK = 1000;

const ChargeSchema = Schema.Struct({
  organizationId: Schema.String,
  userId: Schema.NullOr(Schema.String),
  kind: usageKindSchema,
  sourceId: Schema.String,
  figures: UsageFiguresSchema,
  amountMicroUsd: Schema.Int,
  occurredAt: Schema.Date,
});

export type UsageCharge = typeof ChargeSchema.Type;

const MonthSchema = Schema.Struct({
  organizationId: Schema.String,
  from: Schema.Date,
  to: Schema.Date,
});

const KindTotalSchema = Schema.Struct({ kind: usageKindSchema, amountMicroUsd: Schema.Number });

export type UsageKindTotal = typeof KindTotalSchema.Type;

const MemberTotalSchema = Schema.Struct({
  userId: Schema.NullOr(Schema.String),
  amountMicroUsd: Schema.Number,
});

export type UsageMemberTotal = typeof MemberTotalSchema.Type;

const MemberMonthSchema = Schema.Struct({
  ...MonthSchema.fields,
  member: Schema.NullOr(Schema.String),
});

const DayTotalSchema = Schema.Struct({
  day: Schema.String,
  userId: Schema.NullOr(Schema.String),
  amountMicroUsd: Schema.Number,
});

const TOP_AGENTS = 10;

const RepositoryTotalSchema = Schema.Struct({
  repository: Schema.NullOr(Schema.String),
  amountMicroUsd: Schema.Number,
  sessions: Schema.Number,
  billedMinutes: Schema.Number,
});

export type UsageRepositoryTotal = typeof RepositoryTotalSchema.Type;

const AgentTotalSchema = Schema.Struct({
  agentId: Schema.String,
  title: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(Schema.String),
  userId: Schema.String,
  amountMicroUsd: Schema.Number,
  sessions: Schema.Number,
  billedMinutes: Schema.Number,
});

export type UsageAgentTotal = typeof AgentTotalSchema.Type;

export type UsageDayTotal = typeof DayTotalSchema.Type;

const SandboxDayTotalSchema = Schema.Struct({
  day: Schema.String,
  userId: Schema.NullOr(Schema.String),
  source: Schema.Literals(Object.values(BILLING_TOKEN_SOURCE)),
  billedMinutes: Schema.Number,
});

export type UsageSandboxDayTotal = typeof SandboxDayTotalSchema.Type;

const insertCharges = SqlSchema.findAll({
  Request: Schema.Array(ChargeSchema),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (charges) =>
    Database.use((db) =>
      db
        .insert(usageChargeTable)
        .values([...charges])
        .onConflictDoNothing({ target: [usageChargeTable.kind, usageChargeTable.sourceId] })
        .returning({ id: usageChargeTable.id }),
    ),
});

function inMonth(month: typeof MonthSchema.Type) {
  return and(
    eq(usageChargeTable.organizationId, month.organizationId),
    gte(usageChargeTable.occurredAt, month.from),
    lt(usageChargeTable.occurredAt, month.to),
  );
}

function inMemberMonth(month: typeof MemberMonthSchema.Type) {
  return month.member === null
    ? inMonth(month)
    : and(inMonth(month), eq(usageChargeTable.userId, month.member));
}

const UTC_DAY = sql<string>`to_char(${usageChargeTable.occurredAt} at time zone 'UTC', 'YYYY-MM-DD')`;

const SUMMED = sql<string>`coalesce(${sum(usageChargeTable.amountMicroUsd)}, 0)`.mapWith(Number);

const COUNTED = sql<string>`count(*)`.mapWith(Number);

const MINUTES =
  sql<string>`coalesce(sum((${usageChargeTable.figures} ->> 'billedMinutes')::numeric), 0)`.mapWith(
    Number,
  );

const OWNED = eq(sandboxOwnerTable.sandboxName, sql`${usageChargeTable.figures} ->> 'sandboxName'`);

const SANDBOX_SOURCE_SQL = sql<BillingTokenSource>`case when ${agentAutomationRunSql(agentTable)} or ${agentTable.automationRunId} is not null then ${literal(BILLING_TOKEN_SOURCE.AUTOMATION)} when ${agentTable.kind} = ${literal(AGENT_KIND.MANAGER)} then ${literal(BILLING_TOKEN_SOURCE.MANAGER)} else ${literal(BILLING_TOKEN_SOURCE.INTERACTIVE)} end`;

const findKindTotals = SqlSchema.findAll({
  Request: MonthSchema,
  Result: KindTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({ kind: usageChargeTable.kind, amountMicroUsd: SUMMED })
        .from(usageChargeTable)
        .where(inMonth(month))
        .groupBy(usageChargeTable.kind)
        .orderBy(usageChargeTable.kind),
    ),
});

const findMemberTotals = SqlSchema.findAll({
  Request: MonthSchema,
  Result: MemberTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({ userId: usageChargeTable.userId, amountMicroUsd: SUMMED })
        .from(usageChargeTable)
        .where(inMonth(month))
        .groupBy(usageChargeTable.userId)
        .orderBy(usageChargeTable.userId),
    ),
});

const findDayTotals = SqlSchema.findAll({
  Request: MemberMonthSchema,
  Result: DayTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({ day: UTC_DAY, userId: usageChargeTable.userId, amountMicroUsd: SUMMED })
        .from(usageChargeTable)
        .where(inMemberMonth(month))
        .groupBy(UTC_DAY, usageChargeTable.userId)
        .orderBy(UTC_DAY, usageChargeTable.userId),
    ),
});

const findSandboxDayTotals = SqlSchema.findAll({
  Request: MemberMonthSchema,
  Result: SandboxDayTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({
          day: UTC_DAY,
          userId: usageChargeTable.userId,
          source: SANDBOX_SOURCE_SQL,
          billedMinutes: MINUTES,
        })
        .from(usageChargeTable)
        .leftJoin(sandboxOwnerTable, OWNED)
        .leftJoin(
          agentTable,
          and(
            eq(agentTable.id, sandboxOwnerTable.agentId),
            eq(agentTable.organizationId, usageChargeTable.organizationId),
          ),
        )
        .where(and(inMemberMonth(month), eq(usageChargeTable.kind, USAGE_KIND.SANDBOX_SESSION)))
        .groupBy(UTC_DAY, usageChargeTable.userId, SANDBOX_SOURCE_SQL)
        .orderBy(UTC_DAY, usageChargeTable.userId, SANDBOX_SOURCE_SQL),
    ),
});

const findRepositoryTotals = SqlSchema.findAll({
  Request: MemberMonthSchema,
  Result: RepositoryTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({
          repository: agentRepository.repository,
          amountMicroUsd: SUMMED,
          sessions: COUNTED,
          billedMinutes: MINUTES,
        })
        .from(usageChargeTable)
        .leftJoin(sandboxOwnerTable, OWNED)
        .leftJoin(
          agentTable,
          and(
            eq(agentTable.id, sandboxOwnerTable.agentId),
            eq(agentTable.organizationId, usageChargeTable.organizationId),
          ),
        )
        .leftJoin(agentRepository, JOINS_PRIMARY_REPOSITORY)
        .where(inMemberMonth(month))
        .groupBy(agentRepository.repository)
        .orderBy(desc(SUMMED)),
    ),
});

const findAgentTotals = SqlSchema.findAll({
  Request: Schema.Struct({ ...MemberMonthSchema.fields, readerId: Schema.String }),
  Result: AgentTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          title: sql<
            string | null
          >`case when ${agentVisibleTo(month.readerId)} then ${agentTable.title} end`,
          taskId: sql<
            string | null
          >`case when ${agentVisibleTo(month.readerId)} then ${agentTable.taskId} end`,
          repository: PRIMARY_REPOSITORY,
          userId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
          amountMicroUsd: SUMMED,
          sessions: COUNTED,
          billedMinutes: MINUTES,
        })
        .from(usageChargeTable)
        .innerJoin(sandboxOwnerTable, OWNED)
        .innerJoin(
          agentTable,
          and(
            eq(agentTable.id, sandboxOwnerTable.agentId),
            eq(agentTable.organizationId, usageChargeTable.organizationId),
          ),
        )
        .where(inMemberMonth(month))
        .groupBy(agentTable.id)
        .orderBy(desc(SUMMED), asc(agentTable.id))
        .limit(TOP_AGENTS),
    ),
});

const findEarliest = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, member: Schema.NullOr(Schema.String) }),
  Result: Schema.Struct({ occurredAt: Schema.Date }),
  execute: ({ organizationId, member }) =>
    Database.use((db) =>
      db
        .select({ occurredAt: usageChargeTable.occurredAt })
        .from(usageChargeTable)
        .where(
          member === null
            ? eq(usageChargeTable.organizationId, organizationId)
            : and(
                eq(usageChargeTable.organizationId, organizationId),
                eq(usageChargeTable.userId, member),
              ),
        )
        .orderBy(asc(usageChargeTable.occurredAt))
        .limit(1),
    ),
});

export function utcMonthOf(instant: Date) {
  const year = instant.getUTCFullYear();
  const month = instant.getUTCMonth();

  return { from: new Date(Date.UTC(year, month, 1)), to: new Date(Date.UTC(year, month + 1, 1)) };
}

export function recordUsageCharges(charges: readonly UsageCharge[]): AgentStoreEffect<number> {
  return Effect.map(Effect.forEach(Arr.chunksOf(charges, WRITE_CHUNK), insertCharges), (recorded) =>
    recorded.reduce((total, chunk) => total + chunk.length, 0),
  );
}

export function workspaceMonthTotals(
  organizationId: string,
  instant: Date,
): AgentStoreEffect<readonly UsageKindTotal[]> {
  return findKindTotals({ organizationId, ...utcMonthOf(instant) });
}

export function workspaceMonthMemberTotals(
  organizationId: string,
  instant: Date,
): AgentStoreEffect<readonly UsageMemberTotal[]> {
  return findMemberTotals({ organizationId, ...utcMonthOf(instant) });
}

export function workspaceMonthDayTotals(
  db: WorkspaceDatabase,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageDayTotal[]> {
  return findDayTotals({ organizationId: db.workspace.id, member, ...utcMonthOf(instant) });
}

export function workspaceRangeSandboxDayTotals(
  db: WorkspaceDatabase,
  from: Date,
  to: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageSandboxDayTotal[]> {
  return findSandboxDayTotals({ organizationId: db.workspace.id, from, to, member });
}

export function workspaceMonthRepositoryTotals(
  db: WorkspaceDatabase,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageRepositoryTotal[]> {
  return findRepositoryTotals({ organizationId: db.workspace.id, member, ...utcMonthOf(instant) });
}

export function workspaceMonthTopAgents(
  db: WorkspaceDatabase,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageAgentTotal[]> {
  return findAgentTotals({
    organizationId: db.workspace.id,
    member,
    readerId: db.userId,
    ...utcMonthOf(instant),
  });
}

export function earliestWorkspaceUsage(
  db: WorkspaceDatabase,
  member: string | null,
): AgentStoreEffect<Date | undefined> {
  return Effect.map(
    findEarliest({ organizationId: db.workspace.id, member }),
    (rows) => rows[0]?.occurredAt,
  );
}
