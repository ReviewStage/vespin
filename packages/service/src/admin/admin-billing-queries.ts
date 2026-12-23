import { Database } from "@repo/database/core/query";
import { utcMonthOf, workspaceMonthMemberTotals } from "@repo/database/models/usage-charges";
import { workspaceBilling } from "@repo/database/models/workspace-billing";
import { WORKSPACE_NAME } from "@repo/database/models/workspace-store";
import { organization } from "@repo/database/schemas/auth";
import { usageChargeTable } from "@repo/database/schemas/usage-charge";
import { workspaceBillingTable } from "@repo/database/schemas/workspace-billing";
import { and, desc, eq, gte, lt, sql, sum } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { exemptFromBilling } from "../billing/billing-gate.js";
import { isAdminRole } from "./admin-access.js";
import {
  type AdminBillingSource,
  type AdminBillingWorkspaceSource,
  type AdminWorkspaceBillingSource,
  buildAdminAccountSandboxUsage,
  buildAdminBilling,
  buildAdminWorkspaceBilling,
} from "./admin-billing.js";
import { AggregateColumnSchema, findAccountFaces } from "./admin-queries.js";
import { PERSONAL } from "./admin-workspaces-queries.js";
import type { AdminSeamEffect } from "./seam.js";

const CHARGE_MONTH = sql<string>`to_char(${usageChargeTable.occurredAt} at time zone 'UTC', 'YYYY-MM')`;

const SUMMED = sql<string>`coalesce(${sum(usageChargeTable.amountMicroUsd)}, 0)`;

const CHARGEABLE = sql<boolean>`coalesce(bool_or(${workspaceBillingTable.stripeCustomerId} is not null and ${workspaceBillingTable.blockedAt} is null), false)`;

const MonthRangeSchema = Schema.Struct({ from: Schema.Date, to: Schema.Date });

const WorkspaceUsageSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  personal: Schema.Boolean,
  usageMicroUsd: AggregateColumnSchema,
  chargeable: Schema.Boolean,
});

function between(range: typeof MonthRangeSchema.Type) {
  return and(
    gte(usageChargeTable.occurredAt, range.from),
    lt(usageChargeTable.occurredAt, range.to),
  );
}

const findMonthWorkspaces = SqlSchema.findAll({
  Request: MonthRangeSchema,
  Result: WorkspaceUsageSchema,
  execute: (range) =>
    Database.use((db) =>
      db
        .select({
          id: organization.id,
          name: WORKSPACE_NAME,
          personal: PERSONAL,
          usageMicroUsd: SUMMED,
          chargeable: CHARGEABLE,
        })
        .from(usageChargeTable)
        .innerJoin(organization, eq(organization.id, usageChargeTable.organizationId))
        .leftJoin(
          workspaceBillingTable,
          eq(workspaceBillingTable.organizationId, usageChargeTable.organizationId),
        )
        .where(between(range))
        .groupBy(organization.id, organization.name),
    ),
});

const findLedgerMonths = SqlSchema.findAll({
  Request: Schema.Void,
  Result: Schema.Struct({ month: Schema.String }),
  execute: () =>
    Database.use((db) =>
      db.selectDistinct({ month: CHARGE_MONTH }).from(usageChargeTable).orderBy(desc(CHARGE_MONTH)),
    ),
});

const findWorkspaceMonths = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ month: Schema.String, usageMicroUsd: AggregateColumnSchema }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ month: CHARGE_MONTH, usageMicroUsd: SUMMED })
        .from(usageChargeTable)
        .where(eq(usageChargeTable.organizationId, organizationId))
        .groupBy(CHARGE_MONTH),
    ),
});

const findAccountWorkspaces = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, ...MonthRangeSchema.fields }),
  Result: WorkspaceUsageSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          id: organization.id,
          name: WORKSPACE_NAME,
          personal: PERSONAL,
          usageMicroUsd: SUMMED,
          chargeable: CHARGEABLE,
        })
        .from(usageChargeTable)
        .innerJoin(organization, eq(organization.id, usageChargeTable.organizationId))
        .leftJoin(
          workspaceBillingTable,
          eq(workspaceBillingTable.organizationId, usageChargeTable.organizationId),
        )
        .where(and(eq(usageChargeTable.userId, request.userId), between(request)))
        .groupBy(organization.id, organization.name),
    ),
});

function monthRange(month: string) {
  return utcMonthOf(new Date(`${month}-01T00:00:00.000Z`));
}

function readAdminBillingSource(month: string): AdminSeamEffect<AdminBillingSource> {
  return Effect.map(
    Effect.all([findLedgerMonths(undefined), findMonthWorkspaces(monthRange(month))], {
      concurrency: "unbounded",
    }),
    ([months, workspaces]) => ({ months: months.map((row) => row.month), workspaces }),
  );
}

export function readAdminBilling(
  month: string,
  now: number,
  exemptWorkspaceId: string | undefined,
) {
  return Effect.map(readAdminBillingSource(month), (source) =>
    buildAdminBilling(source, month, now, exemptWorkspaceId),
  );
}

function readWorkspaceBillingSource(
  organizationId: string,
  now: number,
  exemptWorkspaceId: string | undefined,
): AdminSeamEffect<AdminWorkspaceBillingSource> {
  return Effect.gen(function* () {
    const [months, memberTotals, billing] = yield* Effect.all(
      [
        findWorkspaceMonths(organizationId),
        workspaceMonthMemberTotals(organizationId, new Date(now)),
        workspaceBilling(organizationId),
      ],
      { concurrency: "unbounded" },
    );

    const userIds = memberTotals.flatMap((row) => (row.userId === null ? [] : [row.userId]));
    const faces = userIds.length === 0 ? [] : yield* findAccountFaces(userIds);

    const faceById = new Map(
      faces.map(({ role, ...face }) => [face.id, { ...face, admin: isAdminRole(role) }]),
    );

    return {
      months,
      chargeable: Option.match(billing, {
        onNone: () => false,
        onSome: (row) => row.stripeCustomerId !== null && row.blockedAt === null,
      }),
      exempt: exemptFromBilling(organizationId, exemptWorkspaceId),
      members: memberTotals.map((row) => ({
        userId: row.userId,
        account: row.userId === null ? null : (faceById.get(row.userId) ?? null),
        usageMicroUsd: row.amountMicroUsd,
      })),
    };
  });
}

export function readAdminWorkspaceBilling(
  organizationId: string,
  now: number,
  exemptWorkspaceId: string | undefined,
) {
  return Effect.map(readWorkspaceBillingSource(organizationId, now, exemptWorkspaceId), (source) =>
    buildAdminWorkspaceBilling(source, now),
  );
}

export function readAdminAccountSandboxUsage(userId: string, now: number) {
  return Effect.map(
    findAccountWorkspaces({ userId, ...utcMonthOf(new Date(now)) }),
    (workspaces: readonly AdminBillingWorkspaceSource[]) =>
      buildAdminAccountSandboxUsage(workspaces, now),
  );
}
