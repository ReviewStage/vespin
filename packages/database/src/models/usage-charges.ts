import { AGENT_KIND } from "@repo/features/agent-wire";
import { BILLING_TOKEN_SOURCE, type BillingTokenSource } from "@repo/features/billing-wire";
import { NO_OWNER } from "@repo/features/owner-wire";
import { and, asc, desc, eq, gte, isNotNull, lt, sql, sum } from "drizzle-orm";
import { Array as Arr, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import type { WorkspaceDatabase } from "../core/scoped-db.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { sandboxOwnerTable } from "../schemas/sandbox-owner.js";
import { usageChargeTable } from "../schemas/usage-charge.js";
import {
  USAGE_KIND,
  UsageFiguresSchema,
  type UsageKind,
  usageKindSchema,
} from "../usage-vocabulary.js";
import { agentAutomationRunSql } from "./agent-name.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { PRIMARY_REPOSITORY } from "./primary-repository.js";
import { agentVisibleTo, agentWithheldFrom } from "./workspace-store.js";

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
  withheld: Schema.Boolean,
  amountMicroUsd: Schema.Number,
  sessions: Schema.Number,
  billedMinutes: Schema.Number,
});

export type UsageRepositoryTotal = typeof RepositoryTotalSchema.Type;

const AgentTotalSchema = Schema.Struct({
  agentId: Schema.NullOr(Schema.String),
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
  Request: Schema.Struct({ ...MemberMonthSchema.fields, timeZone: Schema.String }),
  Result: SandboxDayTotalSchema,
  execute: (month) =>
    Database.use((db) => {
      const day =
        sql<string>`to_char(${usageChargeTable.occurredAt} at time zone ${month.timeZone}, 'YYYY-MM-DD')`.as(
          "day",
        );

      return db
        .select({
          day,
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
        .groupBy(day, usageChargeTable.userId, SANDBOX_SOURCE_SQL)
        .orderBy(day, usageChargeTable.userId, SANDBOX_SOURCE_SQL);
    }),
});

const chargesByAgent = (viewer: WorkspaceDatabase, month: typeof MemberMonthSchema.Type) => {
  const withheld = agentWithheldFrom(viewer);
  const visible = agentVisibleTo(viewer.userId);

  return queryBuilder
    .select({
      agentId: sql<string | null>`${agentTable.id}`.as("agent_id"),
      withheld: withheld.as("withheld"),
      title: sql<string | null>`case when ${visible} then ${agentTable.title} end`.as("title"),
      taskId: sql<string | null>`case when ${visible} then ${agentTable.taskId} end`.as("task_id"),
      repository: sql<string | null>`case when not ${withheld} then ${PRIMARY_REPOSITORY} end`.as(
        "repository",
      ),
      userId:
        sql<string>`coalesce(case when ${withheld} then ${usageChargeTable.userId} else ${agentTable.userId} end, ${NO_OWNER})`.as(
          "user_id",
        ),
      amountMicroUsd: SUMMED.as("amount_micro_usd"),
      sessions: COUNTED.as("sessions"),
      billedMinutes: MINUTES.as("billed_minutes"),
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
    .where(inMemberMonth(month))
    .groupBy(agentTable.id, usageChargeTable.userId)
    .as("charged");
};

type ChargesByAgent = ReturnType<typeof chargesByAgent>;

const chargeSums = (charged: ChargesByAgent) => ({
  amountMicroUsd: sql<string>`sum(${charged.amountMicroUsd})`.mapWith(Number),
  sessions: sql<string>`sum(${charged.sessions})`.mapWith(Number),
  billedMinutes: sql<string>`sum(${charged.billedMinutes})`.mapWith(Number),
});

const findRepositoryTotals = (viewer: WorkspaceDatabase) =>
  SqlSchema.findAll({
    Request: MemberMonthSchema,
    Result: RepositoryTotalSchema,
    execute: (month) =>
      Database.use((db) => {
        const charged = chargesByAgent(viewer, month);
        const sums = chargeSums(charged);

        return db
          .select({ repository: charged.repository, withheld: charged.withheld, ...sums })
          .from(charged)
          .groupBy(charged.repository, charged.withheld)
          .orderBy(desc(sums.amountMicroUsd));
      }),
  });

const findAgentTotals = (viewer: WorkspaceDatabase) =>
  SqlSchema.findAll({
    Request: MemberMonthSchema,
    Result: AgentTotalSchema,
    execute: (month) =>
      Database.use((db) => {
        const charged = chargesByAgent(viewer, month);
        const sums = chargeSums(charged);

        const agentId = sql<
          string | null
        >`case when not ${charged.withheld} then ${charged.agentId} end`;

        return db
          .select({
            agentId,
            title: charged.title,
            taskId: charged.taskId,
            repository: charged.repository,
            userId: charged.userId,
            ...sums,
          })
          .from(charged)
          .where(isNotNull(charged.agentId))
          .groupBy(agentId, charged.title, charged.taskId, charged.repository, charged.userId)
          .orderBy(desc(sums.amountMicroUsd), asc(agentId))
          .limit(TOP_AGENTS);
      }),
  });

const SOURCE_TIMES_END = "9";

const findLatestOfSource = SqlSchema.findAll({
  Request: Schema.Struct({ kind: usageKindSchema, sourcePrefix: Schema.String }),
  Result: Schema.Struct({ occurredAt: Schema.Date }),
  execute: ({ kind, sourcePrefix }) =>
    Database.use((db) =>
      db
        .select({ occurredAt: usageChargeTable.occurredAt })
        .from(usageChargeTable)
        .where(
          and(
            eq(usageChargeTable.kind, kind),
            gte(usageChargeTable.sourceId, sourcePrefix),
            lt(usageChargeTable.sourceId, `${sourcePrefix}${SOURCE_TIMES_END}`),
          ),
        )
        .orderBy(desc(usageChargeTable.sourceId))
        .limit(1),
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

export function latestChargeOccurredAt(
  kind: UsageKind,
  sourcePrefix: string,
): AgentStoreEffect<Date | undefined> {
  return Effect.map(findLatestOfSource({ kind, sourcePrefix }), (rows) => rows[0]?.occurredAt);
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
  timeZone: string,
): AgentStoreEffect<readonly UsageSandboxDayTotal[]> {
  return findSandboxDayTotals({ organizationId: db.workspace.id, from, to, member, timeZone });
}

export function workspaceMonthRepositoryTotals(
  db: WorkspaceDatabase,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageRepositoryTotal[]> {
  return findRepositoryTotals(db)({
    organizationId: db.workspace.id,
    member,
    ...utcMonthOf(instant),
  });
}

export function workspaceMonthTopAgents(
  db: WorkspaceDatabase,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageAgentTotal[]> {
  return findAgentTotals(db)({
    organizationId: db.workspace.id,
    member,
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
