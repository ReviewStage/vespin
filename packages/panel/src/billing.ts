import type { BillingDailyUsageAnswer, BillingStatusAnswer } from "@repo/features/billing-wire";
import type { DayRange } from "@repo/features/day-range";
import type { ModelProvider } from "@repo/features/models-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { keepPreviousData, queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { askAct } from "./act.js";
import {
  useHeld,
  workspaceBillingQuery,
  workspaceBillingUsageQuery,
  workspaceBillingUsageRetryMutation,
} from "./live-reads.js";
import { QUERY_ROOT } from "./query-keys.js";
import { useTaskWorkspaceOf } from "./tasks/use-task-relation-writes.js";

const MICRO_USD_PER_USD = 1_000_000;

const BILLING_READ_FRESH_MS = 30_000;

export function dollarsOf(microUsd: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    microUsd / MICRO_USD_PER_USD,
  );
}

function billingMembersQuery(workspaceId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_MEMBERS, workspaceId],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_BILLING_MEMBERS, { workspaceId }),
    retry: false,
    refetchOnWindowFocus: true,
  });
}

function billingDailyQuery(workspaceId: string, month: string | undefined, manages: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_DAILY, workspaceId, month ?? null, manages],
    queryFn: () =>
      askAct(
        ACT_KIND.WORKSPACE_BILLING_DAILY,
        month === undefined ? { workspaceId } : { workspaceId, month },
      ),
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}

export function billingBreakdownQuery(
  workspaceId: string,
  month: string | undefined,
  manages: boolean,
) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_BREAKDOWN, workspaceId, month ?? null, manages],
    queryFn: () =>
      askAct(
        ACT_KIND.WORKSPACE_BILLING_BREAKDOWN,
        month === undefined ? { workspaceId } : { workspaceId, month },
      ),
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}

function rangeAsked(workspaceId: string, range: DayRange | undefined) {
  return range === undefined ? { workspaceId } : { workspaceId, from: range.from, to: range.to };
}

export function billingTokensQuery(
  workspaceId: string,
  range: DayRange,
  manages: boolean,
  member?: string | undefined,
  provider?: ModelProvider | undefined,
) {
  const asked = {
    ...rangeAsked(workspaceId, range),
    ...(member === undefined ? undefined : { userId: member }),
    ...(provider === undefined ? undefined : { provider }),
  };

  return queryOptions({
    queryKey: [
      QUERY_ROOT.WORKSPACE_BILLING_TOKENS,
      workspaceId,
      range.from,
      range.to,
      manages,
      member ?? null,
      provider ?? null,
    ],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_BILLING_TOKENS, asked),
    staleTime: BILLING_READ_FRESH_MS,
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[5] === (member ?? null) &&
      previousQuery?.queryKey[6] === (provider ?? null)
        ? previousData
        : undefined,
  });
}

export function billingActivityQuery(
  workspaceId: string,
  range: DayRange | undefined,
  manages: boolean,
  member?: string | undefined,
) {
  const asked = rangeAsked(workspaceId, range);

  return queryOptions({
    queryKey: [
      QUERY_ROOT.WORKSPACE_BILLING_ACTIVITY,
      workspaceId,
      range?.from ?? null,
      range?.to ?? null,
      manages,
      member ?? null,
    ],
    queryFn: () =>
      askAct(
        ACT_KIND.WORKSPACE_BILLING_ACTIVITY,
        member === undefined ? asked : { ...asked, userId: member },
      ),
    staleTime: BILLING_READ_FRESH_MS,
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[5] === (member ?? null) ? previousData : undefined,
  });
}

export function useHeldBilling(
  workspaceId: string | undefined,
  asks = true,
): HeldRead<BillingStatusAnswer> {
  return useHeld(workspaceBillingQuery(asks ? workspaceId : undefined));
}

interface BillingUsage {
  readonly usage: BillingDailyUsageAnswer | undefined;
  readonly failed: boolean;
  readonly error: unknown;
  readonly retry: () => void;
}

export function useBillingUsage(
  workspaceId: string,
  month: string | undefined,
  manages: boolean,
): BillingUsage {
  const held = useHeld(workspaceBillingUsageQuery(workspaceId));
  const { mutate: readHeldAgain } = useMutation(workspaceBillingUsageRetryMutation());

  const query = useQuery({
    ...billingDailyQuery(workspaceId, month, manages),
    enabled: month !== undefined,
  });

  useEffect(() => {
    readHeldAgain({ workspaceId });
  }, [workspaceId, readHeldAgain]);

  const asked = {
    usage: query.data,
    failed: query.data === undefined && query.isError,
    error: query.error,
    retry: () => void query.refetch(),
  };

  if (month === undefined) {
    return {
      usage: heldValue(held),
      failed: held.standing === HELD_STANDING.NEVER_FAILED,
      error: held,
      retry: () => readHeldAgain({ workspaceId }),
    };
  }

  return asked.failed ? asked : { ...asked, usage: query.data ?? heldValue(held) };
}

export function billingIsLive(status: BillingStatusAnswer | undefined): boolean {
  return status?.live === true;
}

export function useBillingShown(workspace: Workspace | undefined): boolean {
  const manages = workspace !== undefined && managesWorkspace(workspace);
  const held = useHeldBilling(workspace?.id, manages);

  const own = useQuery({
    ...billingMembersQuery(workspace?.id ?? ""),
    enabled: workspace !== undefined && !manages,
  });

  return manages ? billingIsLive(heldValue(held)) : own.data?.live === true;
}

export function useOpenTaskBilling(
  onOpenSettings: (link: SettingsLink) => void,
): (taskId: string, manage: boolean) => void {
  const workspaceOf = useTaskWorkspaceOf();

  return useCallback(
    (taskId: string, manage: boolean) => {
      const workspaceId = workspaceOf(taskId);

      const settings = () =>
        onOpenSettings({
          page: SETTINGS_VIEW.BILLING,
          ...(workspaceId === undefined ? undefined : { workspaceId }),
        });

      if (workspaceId === undefined) return settings();

      const kind = manage ? ACT_KIND.WORKSPACE_BILLING_PORTAL : ACT_KIND.WORKSPACE_BILLING_SETUP;

      void askAct(kind, { workspaceId }).catch(settings);
    },
    [workspaceOf, onOpenSettings],
  );
}
