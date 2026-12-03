/**
 * usage-charges.ts -- the usage ledger's writes and reads: charges recorded once per item, and one workspace's month totalled by kind, by member, by day and member, by repository, or by agent.
 *
 * A charge is recorded by its kind and the id its source gives the item
 * (`../schemas/usage-charge.ts`); one already recorded is left as it stood,
 * so a source read again over the same items records nothing new. A month is
 * the UTC calendar month, from its first instant to the next month's, and a
 * charge falls in the month its usage happened in. Every month read names
 * its workspace, so none answers another workspace's charges; the charges
 * not yet sent on to be invoiced are read by their row ids, their items'
 * ids, or their sandbox's name, across workspaces, by the usage queues that send them
 * (`@repo/service`'s `billing/usage-queues.ts`), and stamped as sent once
 * they are.
 */

import { and, asc, desc, eq, gte, inArray, isNull, lt, min, sql, sum } from "drizzle-orm";
import { Array as Arr, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { sandboxOwnerTable } from "../schemas/sandbox-owner.js";
import { usageChargeTable } from "../schemas/usage-charge.js";
import {
  USAGE_KIND,
  UsageFiguresSchema,
  type UsageKind,
  usageKindSchema,
} from "../usage-vocabulary.js";
import type { AgentStoreEffect } from "./agent-store.js";

/**
 * How many charges one statement writes. Note that a write is cut into
 * statements of this many, because a day's sessions run to thousands and
 * Postgres takes at most 65,535 parameters a statement, nine a charge here.
 */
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

/** One billable item as the ledger records it: whose it is, what it was, what it was priced from, and what it cost. */
export type UsageCharge = typeof ChargeSchema.Type;

const MonthSchema = Schema.Struct({
  organizationId: Schema.String,
  from: Schema.Date,
  to: Schema.Date,
});

const KindTotalSchema = Schema.Struct({ kind: usageKindSchema, amountMicroUsd: Schema.Number });

/** What one kind of usage cost a workspace in a month, in micro-dollars. */
export type UsageKindTotal = typeof KindTotalSchema.Type;

const MemberTotalSchema = Schema.Struct({
  userId: Schema.NullOr(Schema.String),
  amountMicroUsd: Schema.Number,
});

/** What a member's usage cost a workspace in a month, in micro-dollars; the usage that was no member's under a null id. */
export type UsageMemberTotal = typeof MemberTotalSchema.Type;

/** A month of one workspace, every member's charges or one member's own alone (`member`, null for every member's). */
const MemberMonthSchema = Schema.Struct({
  ...MonthSchema.fields,
  member: Schema.NullOr(Schema.String),
});

const DayTotalSchema = Schema.Struct({
  day: Schema.String,
  userId: Schema.NullOr(Schema.String),
  amountMicroUsd: Schema.Number,
});

/** How many agents' month the workspace's agents read answers, the most costly first. */
const TOP_AGENTS = 10;

const RepositoryTotalSchema = Schema.Struct({
  repository: Schema.NullOr(Schema.String),
  amountMicroUsd: Schema.Number,
  sessions: Schema.Number,
  billedMinutes: Schema.Number,
});

/** What a repository's agents' sessions cost a workspace in a month, in micro-dollars, how many there were, and their billed minutes; the sessions of no repository on record under a null one. */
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

/** What one agent's sessions cost a workspace in a month, in micro-dollars, how many there were, and their billed minutes, with the agent's title, task, repository, and starter. */
export type UsageAgentTotal = typeof AgentTotalSchema.Type;

/** What a member's usage cost a workspace on one UTC day (`YYYY-MM-DD`), in micro-dollars; the usage that was no member's under a null id. */
export type UsageDayTotal = typeof DayTotalSchema.Type;

const insertCharges = SqlSchema.findAll({
  Request: Schema.Array(ChargeSchema),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (charges) =>
    Database.use((db) =>
      db
        .insert(usageChargeTable)
        .values([...charges])
        // An item already charged stands as it was first charged.
        .onConflictDoNothing({ target: [usageChargeTable.kind, usageChargeTable.sourceId] })
        .returning({ id: usageChargeTable.id }),
    ),
});

const UnsentSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
  kind: usageKindSchema,
  amountMicroUsd: Schema.Int,
  occurredAt: Schema.Date,
});

/** A charge not yet sent on to be invoiced: its row's id, whose it is, what kind, what it cost, and when it happened. */
export type UnsentUsageCharge = typeof UnsentSchema.Type;

const findUnsent = SqlSchema.findAll({
  Request: Schema.Struct({ ids: Schema.Array(Schema.String) }),
  Result: UnsentSchema,
  execute: ({ ids }) =>
    Database.use((db) =>
      db
        .select({
          id: usageChargeTable.id,
          organizationId: usageChargeTable.organizationId,
          kind: usageChargeTable.kind,
          amountMicroUsd: usageChargeTable.amountMicroUsd,
          occurredAt: usageChargeTable.occurredAt,
        })
        .from(usageChargeTable)
        .where(and(inArray(usageChargeTable.id, [...ids]), isNull(usageChargeTable.sentAt)))
        .orderBy(asc(usageChargeTable.id)),
    ),
});

const findUnsentOfSources = SqlSchema.findAll({
  Request: Schema.Struct({ kind: usageKindSchema, sourceIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ kind, sourceIds }) =>
    Database.use((db) =>
      db
        .select({ id: usageChargeTable.id })
        .from(usageChargeTable)
        .where(
          and(
            eq(usageChargeTable.kind, kind),
            inArray(usageChargeTable.sourceId, [...sourceIds]),
            isNull(usageChargeTable.sentAt),
          ),
        )
        .orderBy(asc(usageChargeTable.id)),
    ),
});

const findUnsentOfSandbox = SqlSchema.findAll({
  Request: Schema.Struct({ sandboxName: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ sandboxName }) =>
    Database.use((db) =>
      db
        .select({ id: usageChargeTable.id })
        .from(usageChargeTable)
        .where(
          and(
            eq(usageChargeTable.kind, USAGE_KIND.SANDBOX_SESSION),
            // Note that the expression is spelled as the partial index spells it, so the read uses it.
            sql`(${usageChargeTable.figures} ->> 'sandboxName') = ${sandboxName}`,
            sql`${usageChargeTable.sentAt} is null`,
          ),
        )
        .orderBy(asc(usageChargeTable.id)),
    ),
});

const findEarliestUnsent = SqlSchema.findAll({
  Request: Schema.Struct({ organizationIds: Schema.Array(Schema.String), since: Schema.Date }),
  Result: Schema.Struct({ organizationId: Schema.String, occurredAt: Schema.Date }),
  execute: ({ organizationIds, since }) =>
    Database.use((db) =>
      db
        .select({
          organizationId: usageChargeTable.organizationId,
          occurredAt: sql<Date>`${min(usageChargeTable.occurredAt)}`.mapWith(
            usageChargeTable.occurredAt,
          ),
        })
        .from(usageChargeTable)
        .where(
          and(
            inArray(usageChargeTable.organizationId, [...organizationIds]),
            isNull(usageChargeTable.sentAt),
            gte(usageChargeTable.occurredAt, since),
          ),
        )
        .groupBy(usageChargeTable.organizationId),
    ),
});

const stampSent = SqlSchema.void({
  Request: Schema.Struct({ ids: Schema.Array(Schema.String), sentAt: Schema.Date }),
  execute: ({ ids, sentAt }) =>
    Database.use((db) =>
      db
        .update(usageChargeTable)
        .set({ sentAt })
        .where(and(inArray(usageChargeTable.id, [...ids]), isNull(usageChargeTable.sentAt))),
    ),
});

/** The workspace's charges that fall in the month. */
function inMonth(month: typeof MonthSchema.Type) {
  return and(
    eq(usageChargeTable.organizationId, month.organizationId),
    gte(usageChargeTable.occurredAt, month.from),
    lt(usageChargeTable.occurredAt, month.to),
  );
}

/** The workspace's charges that fall in the month, the member's own alone where one is named. */
function inMemberMonth(month: typeof MemberMonthSchema.Type) {
  return month.member === null
    ? inMonth(month)
    : and(inMonth(month), eq(usageChargeTable.userId, month.member));
}

/** The UTC day a charge happened on, as `YYYY-MM-DD`. */
const UTC_DAY = sql<string>`to_char(${usageChargeTable.occurredAt} at time zone 'UTC', 'YYYY-MM-DD')`;

/** The month's charges summed, as a number: a bigint's sum is Postgres's numeric, read as text. */
const SUMMED = sql<string>`coalesce(${sum(usageChargeTable.amountMicroUsd)}, 0)`.mapWith(Number);

/** How many charges a group holds, as a number: Postgres's count is a bigint, read as text. */
const COUNTED = sql<string>`count(*)`.mapWith(Number);

/** The billed minutes of a group's sessions summed, which their figures carry. */
const MINUTES =
  sql<string>`coalesce(sum((${usageChargeTable.figures} ->> 'billedMinutes')::numeric), 0)`.mapWith(
    Number,
  );

/** The sandbox a session's charge ran in, by the name its figures carry. */
const OWNED = eq(sandboxOwnerTable.sandboxName, sql`${usageChargeTable.figures} ->> 'sandboxName'`);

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

const findRepositoryTotals = SqlSchema.findAll({
  Request: MemberMonthSchema,
  Result: RepositoryTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({
          repository: agentTable.repository,
          amountMicroUsd: SUMMED,
          sessions: COUNTED,
          billedMinutes: MINUTES,
        })
        .from(usageChargeTable)
        .leftJoin(sandboxOwnerTable, OWNED)
        // Note that an agent since moved to another workspace names no repository here, as Top agents leaves it out.
        .leftJoin(
          agentTable,
          and(
            eq(agentTable.id, sandboxOwnerTable.agentId),
            eq(agentTable.organizationId, usageChargeTable.organizationId),
          ),
        )
        .where(inMemberMonth(month))
        .groupBy(agentTable.repository)
        .orderBy(desc(SUMMED)),
    ),
});

const findAgentTotals = SqlSchema.findAll({
  Request: MemberMonthSchema,
  Result: AgentTotalSchema,
  execute: (month) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          title: agentTable.title,
          taskId: agentTable.taskId,
          repository: agentTable.repository,
          userId: agentTable.userId,
          amountMicroUsd: SUMMED,
          sessions: COUNTED,
          billedMinutes: MINUTES,
        })
        .from(usageChargeTable)
        .innerJoin(sandboxOwnerTable, OWNED)
        // Note that the agent must be the workspace's own, as the charge is, so no other workspace's agent is named.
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
        // Note that the earliest row is read along the workspace's index by instant, never by scanning its history.
        .orderBy(asc(usageChargeTable.occurredAt))
        .limit(1),
    ),
});

/** The UTC calendar month the instant falls in: its first instant, and the next month's. */
export function utcMonthOf(instant: Date) {
  const year = instant.getUTCFullYear();
  const month = instant.getUTCMonth();

  return { from: new Date(Date.UTC(year, month, 1)), to: new Date(Date.UTC(year, month + 1, 1)) };
}

/** Records the charges, leaving any item already charged as it stood; how many were new. */
export function recordUsageCharges(charges: readonly UsageCharge[]): AgentStoreEffect<number> {
  return Effect.map(Effect.forEach(Arr.chunksOf(charges, WRITE_CHUNK), insertCharges), (recorded) =>
    recorded.reduce((total, chunk) => total + chunk.length, 0),
  );
}

/** What each kind of usage cost the workspace in the UTC month the instant falls in; a kind with no charges is left out. */
export function workspaceMonthTotals(
  organizationId: string,
  instant: Date,
): AgentStoreEffect<readonly UsageKindTotal[]> {
  return findKindTotals({ organizationId, ...utcMonthOf(instant) });
}

/** What each member's usage cost the workspace in the UTC month the instant falls in, the usage that was no member's under a null id; a member with no charges is left out. */
export function workspaceMonthMemberTotals(
  organizationId: string,
  instant: Date,
): AgentStoreEffect<readonly UsageMemberTotal[]> {
  return findMemberTotals({ organizationId, ...utcMonthOf(instant) });
}

/**
 * What each member's usage cost the workspace on each UTC day of the month
 * the instant falls in, the usage that was no member's under a null id, or
 * the named member's own alone; a day or member with no charges is left out.
 * The days of a month sum to its member totals, being the same rows.
 */
export function workspaceMonthDayTotals(
  organizationId: string,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageDayTotal[]> {
  return findDayTotals({ organizationId, member, ...utcMonthOf(instant) });
}

/**
 * What the agents of each repository cost the workspace in the UTC month the
 * instant falls in, the most first, or the named member's own alone: their
 * sessions' amount, count, and billed minutes. A session of no repository on
 * record (a drive's fill, an agent started on none, or one since deleted or
 * moved to another workspace)
 * falls under a null one, so the rows sum to the month's total.
 */
export function workspaceMonthRepositoryTotals(
  organizationId: string,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageRepositoryTotal[]> {
  return findRepositoryTotals({ organizationId, member, ...utcMonthOf(instant) });
}

/** The workspace's most costly agents in the UTC month the instant falls in, the most first, or the named member's own alone; an agent since deleted is left out. */
export function workspaceMonthTopAgents(
  organizationId: string,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly UsageAgentTotal[]> {
  return findAgentTotals({ organizationId, member, ...utcMonthOf(instant) });
}

/** When the workspace's earliest charge happened, or the named member's earliest; none where there is none. */
export function earliestWorkspaceUsage(
  organizationId: string,
  member: string | null,
): AgentStoreEffect<Date | undefined> {
  return Effect.map(findEarliest({ organizationId, member }), (rows) => rows[0]?.occurredAt);
}

/** The charges among the row ids named that are not yet sent on, in the order of their ids; one sent or no charge's is left out. */
export function unsentUsageChargesOf(
  ids: readonly string[],
): AgentStoreEffect<readonly UnsentUsageCharge[]> {
  if (ids.length === 0) return Effect.succeed([]);

  return Effect.map(
    Effect.forEach(Arr.chunksOf(ids, WRITE_CHUNK), (chunk) => findUnsent({ ids: chunk })),
    (pages) => pages.flat(),
  );
}

/** The row ids of the charges of the kind whose items are those named that are not yet sent on, whether recorded just now or before. */
export function unsentChargeIdsOf(
  kind: UsageKind,
  sourceIds: readonly string[],
): AgentStoreEffect<readonly string[]> {
  if (sourceIds.length === 0) return Effect.succeed([]);

  return Effect.map(
    Effect.forEach(Arr.chunksOf(sourceIds, WRITE_CHUNK), (chunk) =>
      findUnsentOfSources({ kind, sourceIds: chunk }),
    ),
    (rows) => rows.flat().map((row) => row.id),
  );
}

/** The row ids of the named sandbox's session charges not yet sent on, however long ago they were recorded. */
export function unsentSandboxChargeIds(sandboxName: string): AgentStoreEffect<readonly string[]> {
  return Effect.map(findUnsentOfSandbox({ sandboxName }), (rows) => rows.map((row) => row.id));
}

/** When each of the workspaces' earliest charge not yet sent on happened, at or after `since`; a workspace with none is left out. */
export function earliestUnsentUsage(
  organizationIds: readonly string[],
  since: Date,
): AgentStoreEffect<ReadonlyMap<string, Date>> {
  if (organizationIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findEarliestUnsent({ organizationIds, since }),
    (rows) => new Map(rows.map((row) => [row.organizationId, row.occurredAt])),
  );
}

/** Stamps the charges as sent on at the instant; one already stamped keeps its first stamp. */
export function markUsageChargesSent(ids: readonly string[], sentAt: Date): AgentStoreEffect<void> {
  return ids.length === 0 ? Effect.void : stampSent({ ids, sentAt });
}
