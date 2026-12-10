import type {
  AdminDayDetail,
  AdminMetrics,
  AdminReliability,
  AdminUserDetail,
  AdminUserList,
  AdminWorkspaceDetail,
  AdminWorkspaceList,
} from "@repo/features/admin-answer-wire";
import type { AdminBilling } from "@repo/features/admin-billing-wire";
import type { AdminCatalog } from "@repo/features/admin-catalog-wire";
import type { AdminCost } from "@repo/features/admin-cost-wire";
import {
  ADMIN_UNANSWERED,
  type AdminBillingQuery,
  type AdminDayQuery,
  type AdminReadAnswer,
  type AdminReadParams,
  type AdminRefused,
  type AdminUserQuery,
  type AdminUsersQuery,
  type AdminWindowedQuery,
  type AdminWorkspaceQuery,
  type AdminWorkspacesQuery,
} from "@repo/features/admin-wire";
import { createContext, useContext } from "react";

export class AdminReadRefused extends Error {
  constructor(readonly refused: AdminRefused) {
    super(`The admin read was refused: ${refused}.`);
    this.name = "AdminReadRefused";
  }
}

export interface AdminReads {
  readonly catalog: (signal: AbortSignal) => Promise<AdminCatalog>;
  readonly metrics: (query: AdminWindowedQuery, signal: AbortSignal) => Promise<AdminMetrics>;
  readonly cost: (query: AdminWindowedQuery, signal: AbortSignal) => Promise<AdminCost>;
  readonly billing: (query: AdminBillingQuery, signal: AbortSignal) => Promise<AdminBilling>;
  readonly reliability: (
    query: AdminWindowedQuery,
    signal: AbortSignal,
  ) => Promise<AdminReliability>;
  readonly users: (query: AdminUsersQuery, signal: AbortSignal) => Promise<AdminUserList>;
  readonly user: (query: AdminUserQuery, signal: AbortSignal) => Promise<AdminUserDetail>;
  readonly day: (query: AdminDayQuery, signal: AbortSignal) => Promise<AdminDayDetail>;
  readonly workspaces: (
    query: AdminWorkspacesQuery,
    signal: AbortSignal,
  ) => Promise<AdminWorkspaceList>;
  readonly workspace: (
    query: AdminWorkspaceQuery,
    signal: AbortSignal,
  ) => Promise<AdminWorkspaceDetail>;
  readonly favorite: (id: string, favorite: boolean) => Promise<boolean>;
}

async function readAnswered<T, Query extends object>(
  ask: (params: AdminReadParams) => Promise<AdminReadAnswer>,
  procedure: AdminReadParams["procedure"],
  query: Query,
): Promise<T> {
  // SAFETY: every admin query is a set of optional string parameters (`admin-wire.ts`).
  const answered = await ask({ procedure, query: query as Record<string, string> });

  if ("refused" in answered) {
    if (answered.refused === ADMIN_UNANSWERED) throw new Error("The admin read was not answered.");
    throw new AdminReadRefused(answered.refused satisfies AdminRefused);
  }

  // SAFETY: the answer passes through as the service gave it, which is the shape `admin-answer-wire.ts` names for this procedure.
  return answered.answer as T;
}

export function adminReadsAnswering(
  ask: (params: AdminReadParams) => Promise<AdminReadAnswer>,
  favorite: AdminReads["favorite"],
): AdminReads {
  return {
    catalog: () => readAnswered(ask, "catalog", {}),
    metrics: (query) => readAnswered(ask, "metrics", query),
    cost: (query) => readAnswered(ask, "cost", query),
    billing: (query) => readAnswered(ask, "billing", query),
    reliability: (query) => readAnswered(ask, "reliability", query),
    users: (query) => readAnswered(ask, "users", query),
    user: (query) => readAnswered(ask, "user", query),
    day: (query) => readAnswered(ask, "day", query),
    workspaces: (query) => readAnswered(ask, "workspaces", query),
    workspace: (query) => readAnswered(ask, "workspace", query),
    favorite,
  };
}

interface AdminGate {
  readonly heldAtGate?: () => boolean;
  readonly signedOut: () => React.JSX.Element;
  readonly forbidden: (props: {
    email: string | undefined;
    onSignOut: () => void;
  }) => React.JSX.Element;
}

interface AdminAddress {
  readonly accountHref: (id: string) => string | undefined;
  readonly workspaceHref: (id: string) => string | undefined;
  readonly search: () => string;
  readonly keepSearch: (query: string) => void;
  readonly onSearchMoved: (listener: () => void) => () => void;
}

export interface AdminDoors {
  readonly reads: AdminReads;
  readonly gate: AdminGate;
  readonly address?: AdminAddress;
  readonly impersonate?: (userId: string) => Promise<string | undefined>;
  readonly openLink?: (href: string) => void;
}

const AdminDoorsContext = createContext<AdminDoors | undefined>(undefined);

export const AdminDoorsProvider = AdminDoorsContext.Provider;

export function useAdminDoorsIfAny(): AdminDoors | undefined {
  return useContext(AdminDoorsContext);
}

export function useAdminDoors(): AdminDoors {
  const doors = useContext(AdminDoorsContext);

  if (doors === undefined)
    throw new Error("An admin screen was drawn with no AdminDoorsProvider above it.");

  return doors;
}
