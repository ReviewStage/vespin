import type { DatabaseServices } from "@repo/database/core/query";
import { billableMicroUsd, INCLUDED_USAGE_MICRO_USD } from "@repo/database/usage-vocabulary";
import type {
  AdminAccountSandboxUsage,
  AdminBillingFigures,
  AdminBillingMemberUsage,
  AdminWorkspaceBilling,
  AdminWorkspaceOwner,
} from "@repo/features/admin-answer-wire";
import type { AdminBilling, AdminBillingWorkspace } from "@repo/features/admin-billing-wire";
import { type AdminBillingQuery, adminMonthKey, utcMonthKey } from "@repo/features/admin-wire";
import { Clock, Effect } from "effect";
import { admitsCloudStart, exemptFromBilling } from "../billing/billing-gate.js";
import { ADMIN_REFUSAL, type AdminRefusal } from "./http-effect.js";
import { type AdminSeamEffect, unavailableSeam } from "./seam.js";

const MICRO_USD_PER_USD = 1_000_000;

export interface AdminBillingWorkspaceSource {
  id: string;
  name: string;
  personal: boolean;
  usageMicroUsd: number;
  chargeable: boolean;
}

export interface AdminBillingSource {
  months: readonly string[];
  workspaces: readonly AdminBillingWorkspaceSource[];
}

export interface AdminWorkspaceBillingSource {
  months: readonly { month: string; usageMicroUsd: number }[];
  chargeable: boolean;
  exempt: boolean;
  members: readonly {
    userId: string | null;
    account: AdminWorkspaceOwner | null;
    usageMicroUsd: number;
  }[];
}

function usd(microUsd: number): number {
  return microUsd / MICRO_USD_PER_USD;
}

function billingFigures(usageMicroUsd: number): AdminBillingFigures {
  return {
    usageUsd: usd(usageMicroUsd),
    includedUsd: usd(INCLUDED_USAGE_MICRO_USD),
    billableUsd: usd(billableMicroUsd(usageMicroUsd)),
  };
}

function wouldRefuse(
  month: string,
  currentMonth: string,
  usageMicroUsd: number,
  chargeable: boolean,
  exempt: boolean,
): boolean {
  return month === currentMonth && !admitsCloudStart({ usageMicroUsd, chargeable, exempt });
}

function byUsage<Row extends { usageMicroUsd: number }>(
  idOf: (row: Row) => string,
): (left: Row, right: Row) => number {
  return (left, right) =>
    right.usageMicroUsd === left.usageMicroUsd
      ? idOf(left).localeCompare(idOf(right))
      : right.usageMicroUsd - left.usageMicroUsd;
}

function offeredMonths(held: readonly string[], currentMonth: string): string[] {
  return [...new Set([currentMonth, ...held])].sort().reverse();
}

export function buildAdminBilling(
  source: AdminBillingSource,
  month: string,
  now: number,
  exemptWorkspaceId: string | undefined,
): AdminBilling {
  const currentMonth = utcMonthKey(now);

  const workspaces: AdminBillingWorkspace[] = [...source.workspaces]
    .sort(byUsage((row) => row.id))
    .map((row) => ({
      id: row.id,
      name: row.name,
      personal: row.personal,
      ...billingFigures(row.usageMicroUsd),
      wouldRefuse: wouldRefuse(
        month,
        currentMonth,
        row.usageMicroUsd,
        row.chargeable,
        exemptFromBilling(row.id, exemptWorkspaceId),
      ),
    }));

  const usageMicroUsd = source.workspaces.reduce((total, row) => total + row.usageMicroUsd, 0);

  const billable = source.workspaces.map((row) => billableMicroUsd(row.usageMicroUsd));

  return {
    generatedAt: now,
    month,
    currentMonth,
    months: offeredMonths(source.months, currentMonth),
    includedUsd: usd(INCLUDED_USAGE_MICRO_USD),
    totals: {
      usageUsd: usd(usageMicroUsd),
      billableUsd: usd(billable.reduce((total, each) => total + each, 0)),
      workspacesOver: billable.filter((each) => each > 0).length,
    },
    workspaces,
  };
}

export function buildAdminWorkspaceBilling(
  source: AdminWorkspaceBillingSource,
  now: number,
): AdminWorkspaceBilling {
  const currentMonth = utcMonthKey(now);
  const usageByMonth = new Map(source.months.map((row) => [row.month, row.usageMicroUsd]));
  const currentUsage = usageByMonth.get(currentMonth) ?? 0;

  const members: AdminBillingMemberUsage[] = [...source.members]
    .sort(byUsage((row) => row.userId ?? ""))
    .map((row) => ({ userId: row.userId, account: row.account, usageUsd: usd(row.usageMicroUsd) }));

  return {
    currentMonth,
    months: offeredMonths([...usageByMonth.keys()], currentMonth).map((month) => ({
      month,
      ...billingFigures(usageByMonth.get(month) ?? 0),
    })),
    wouldRefuse: wouldRefuse(
      currentMonth,
      currentMonth,
      currentUsage,
      source.chargeable,
      source.exempt,
    ),
    members,
  };
}

export function buildAdminAccountSandboxUsage(
  workspaces: readonly AdminBillingWorkspaceSource[],
  now: number,
): AdminAccountSandboxUsage {
  return {
    month: utcMonthKey(now),
    workspaces: [...workspaces].sort(byUsage((row) => row.id)).map((row) => ({
      id: row.id,
      name: row.name,
      personal: row.personal,
      usageUsd: usd(row.usageMicroUsd),
    })),
  };
}

export interface AdminBillingOptions {
  query: AdminBillingQuery;
  readBilling: (month: string, now: number) => AdminSeamEffect<AdminBilling>;
}

export function handleAdminBilling(
  options: AdminBillingOptions,
): Effect.Effect<AdminBilling, AdminRefusal, DatabaseServices> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) => {
    const month = adminMonthKey(options.query.month, now);

    if (month === undefined) return Effect.fail(ADMIN_REFUSAL.INVALID_MONTH);

    return options
      .readBilling(month, now)
      .pipe(Effect.catchCause((cause) => unavailableSeam("admin billing read failed", cause)));
  });
}
