import {
  ADMIN_READ,
  type AdminDayQuery,
  type AdminUserQuery,
  type AdminUsersQuery,
  type AdminWindowedQuery,
  type AdminWorkspaceQuery,
  type AdminWorkspacesQuery,
} from "@repo/features/admin-wire";
import {
  keepPreviousData,
  type QueryKey,
  queryOptions,
  type UseQueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { QUERY_ROOT } from "../query-keys.js";
import { type AdminReads, useAdminDoors } from "./admin-doors.js";
import { useAdminOpenSpan } from "./admin-open.js";
import type { AdminReadArms } from "./admin-read-view.js";

const SIGN_OUT = "sign-out";

const ADMIN_READ_OPTIONS = { retry: false } as const;

export function adminCatalogQuery(reads: AdminReads) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.CATALOG],
    queryFn: ({ signal }) => reads.catalog(signal),
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminMetricsQuery(reads: AdminReads, query: AdminWindowedQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.METRICS, query.scope, query.window],
    queryFn: ({ signal }) => reads.metrics(query, signal),
    placeholderData: keepPreviousData,
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminCostQuery(reads: AdminReads, query: AdminWindowedQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.COST, query.scope, query.window],
    queryFn: ({ signal }) => reads.cost(query, signal),
    placeholderData: keepPreviousData,
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminReliabilityQuery(reads: AdminReads, query: AdminWindowedQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.RELIABILITY, query.scope, query.window],
    queryFn: ({ signal }) => reads.reliability(query, signal),
    placeholderData: keepPreviousData,
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminAgentsQuery(reads: AdminReads, query: AdminWindowedQuery) {
  return queryOptions({
    queryKey: [
      QUERY_ROOT.ADMIN,
      ADMIN_READ.COST,
      ADMIN_READ.RELIABILITY,
      query.scope,
      query.window,
    ],
    queryFn: async ({ signal }) => {
      const [cost, reliability] = await Promise.all([
        reads.cost(query, signal),
        reads.reliability(query, signal),
      ]);

      return {
        cost,
        harnesses: reliability.agentHarnesses,
        databaseReachable: reliability.systemHealth.database.reachable,
      };
    },
    placeholderData: keepPreviousData,
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminUsersQuery(reads: AdminReads, query: AdminUsersQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.USERS, query.scope, query.window, query.search],
    queryFn: ({ signal }) => reads.users(query, signal),
    placeholderData: keepPreviousData,
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminWorkspacesQuery(reads: AdminReads, query: AdminWorkspacesQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.WORKSPACES, query.scope, query.kind, query.search],
    queryFn: ({ signal }) => reads.workspaces(query, signal),
    placeholderData: keepPreviousData,
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminUserQuery(reads: AdminReads, query: AdminUserQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.USER, query.id, query.window],
    queryFn: ({ signal }) => reads.user(query, signal),
    placeholderData: (shown) => (shown?.account.id === query.id ? shown : undefined),
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminWorkspaceQuery(reads: AdminReads, query: AdminWorkspaceQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.WORKSPACE, query.id],
    queryFn: ({ signal }) => reads.workspace(query, signal),
    placeholderData: (shown) => (shown?.workspace.id === query.id ? shown : undefined),
    ...ADMIN_READ_OPTIONS,
  });
}

export function adminDayQuery(reads: AdminReads, query: AdminDayQuery) {
  return queryOptions({
    queryKey: [QUERY_ROOT.ADMIN, ADMIN_READ.DAY, query.date, query.scope],
    queryFn: ({ signal }) => reads.day(query, signal),
    placeholderData: (shown) => (shown?.day === query.date ? shown : undefined),
    ...ADMIN_READ_OPTIONS,
  });
}

export function useAdminRead<T, Key extends QueryKey>(
  queryOf: (reads: AdminReads) => UseQueryOptions<T, Error, T, Key>,
): Pick<AdminReadArms<T>, "read" | "gate"> {
  const { reads, gate } = useAdminDoors();
  const read = useQuery({ ...queryOf(reads), enabled: !gate.heldAtGate?.() });
  useAdminOpenSpan(read);

  return { read, gate };
}

export function useAdminSignOut(signOut: () => Promise<void>) {
  const queryClient = useQueryClient();
  const reads = { queryKey: [QUERY_ROOT.ADMIN] };

  return useMutation({
    mutationKey: [QUERY_ROOT.ADMIN, SIGN_OUT],
    mutationFn: async () => {
      await queryClient.cancelQueries(reads);
      await signOut();
    },
    onSuccess: () => queryClient.resetQueries(reads),
  });
}
