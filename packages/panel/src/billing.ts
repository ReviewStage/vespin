/**
 * billing.ts -- a workspace's billing as the panel reads it: whether billing is on, set up, or blocked, and this month's usage, asked of the service through the host.
 *
 * Billing is on or off for every workspace at once, as the service's
 * deployment says, so the Billing page stands only while the service answers
 * that it is on, read at runtime: from the status for a workspace the reader
 * manages, and from the usage by member for any other, which answers a
 * member their own month alone; turning billing on needs no client release.
 */

import type { BillingDailyUsageAnswer, BillingStatusAnswer } from "@repo/features/billing-wire";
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
import { useInstantWorkspaceWrites } from "./settings/instant-writes.js";
import { useTaskWorkspaceOf } from "./tasks/use-task-relation-writes.js";

const MICRO_USD_PER_USD = 1_000_000;

/** Micro-dollars as dollars and cents, as an invoice would say them. */
export function dollarsOf(microUsd: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    microUsd / MICRO_USD_PER_USD,
  );
}

/** The workspace's billing, read as a place drawing it opens and on Try again. */
export function billingStatusQuery(workspaceId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING, workspaceId],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_BILLING_STATUS, { workspaceId }),
    retry: false,
    // Note that the shared client turns focus refetches off, but a member returns from Stripe's page to this window, so it reads the status again as it regains focus.
    refetchOnWindowFocus: true,
  });
}

/** The workspace's usage this month by member, every member's to an owner or admin and the reader's own to a member, read as Billing opens. */
function billingMembersQuery(workspaceId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_MEMBERS, workspaceId],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_BILLING_MEMBERS, { workspaceId }),
    retry: false,
    // Note that it reads again on regained focus as the status does, so the rows by member advance with the total above them.
    refetchOnWindowFocus: true,
  });
}

/**
 * A UTC month of the workspace's usage by day and member, this month where
 * none is named: every member's to an owner or admin and the reader's own to
 * a member. Note that it is keyed by whether the reader manages the
 * workspace, so a member never draws an answer read while they still did.
 */
function billingDailyQuery(workspaceId: string, month: string | undefined, manages: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_DAILY, workspaceId, month ?? null, manages],
    queryFn: () =>
      askAct(
        ACT_KIND.WORKSPACE_BILLING_DAILY,
        month === undefined ? { workspaceId } : { workspaceId, month },
      ),
    retry: false,
    // Note that it reads again on regained focus as the status does, so the days advance with the total above them.
    refetchOnWindowFocus: true,
    // Note that the month read before stands while another is read, so the month's pop-up and chart do not fall back to a skeleton.
    placeholderData: keepPreviousData,
  });
}

/**
 * A UTC month of the workspace's usage by repository and its most costly
 * agents, this month where none is named. Note that it is keyed by whether
 * the reader manages the workspace, because a member's answer is their own
 * alone and its rows by repository say no member to pick them by.
 */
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

/** A UTC month of the workspace's tokens by member and model, this month where none is named, keyed by whether the reader manages the workspace as the breakdown is. */
export function billingTokensQuery(
  workspaceId: string,
  month: string | undefined,
  manages: boolean,
) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_TOKENS, workspaceId, month ?? null, manages],
    queryFn: () =>
      askAct(
        ACT_KIND.WORKSPACE_BILLING_TOKENS,
        month === undefined ? { workspaceId } : { workspaceId, month },
      ),
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}

/** A UTC month of the workspace's coding agents started and pull requests merged, this month where none is named, keyed by whether the reader manages the workspace as the breakdown is. */
export function billingActivityQuery(
  workspaceId: string,
  month: string | undefined,
  manages: boolean,
) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_ACTIVITY, workspaceId, month ?? null, manages],
    queryFn: () =>
      askAct(
        ACT_KIND.WORKSPACE_BILLING_ACTIVITY,
        month === undefined ? { workspaceId } : { workspaceId, month },
      ),
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}

/** A workspace's billing as a place reads it under Instant surfaces: whether the host holds it there, and what it holds. */
interface HeldBilling {
  readonly instant: boolean;
  readonly held: HeldRead<BillingStatusAnswer>;
}

/**
 * A workspace's billing as the host holds it under Instant surfaces in that
 * workspace (`LIVE_READ.WORKSPACE_BILLING`), kept across a launch under the
 * account and the workspace and read again as a window comes forward, as
 * `billingStatusQuery` is; nothing held where it is off, or where `asks`
 * says the reader may not ask. Note that whether it is on is answered
 * beside it, so a place falls back to `billingStatusQuery` where it is not.
 */
export function useHeldBilling(workspaceId: string | undefined, asks = true): HeldBilling {
  const instant = useInstantWorkspaceWrites(workspaceId);
  const held = useHeld(workspaceBillingQuery(instant && asks ? workspaceId : undefined));

  return { instant, held };
}

/** A month of a workspace's usage as Billing draws it, read one way or the other below. */
interface BillingUsage {
  /** The month read, kept or live; none until it is read. */
  readonly usage: BillingDailyUsageAnswer | undefined;
  /** Whether nothing stands to draw and the read failed, the one state that offers Try again. */
  readonly failed: boolean;
  /** What failed, as Try again's report files it. */
  readonly error: unknown;
  readonly retry: () => void;
}

/**
 * A month of a workspace's usage by day and member, as Settings › Billing
 * reads it: `billingDailyQuery` where Instant surfaces is off in the
 * workspace, as before; and where it is on, this month as the host holds it
 * (`LIVE_READ.WORKSPACE_BILLING_USAGE`), kept across a launch as the reader
 * may see it and read again as a window comes forward and as the page
 * opens, while another month the pop-up picks is read by its query, this
 * month standing meanwhile as the month read before does.
 */
export function useBillingUsage(
  workspaceId: string,
  month: string | undefined,
  manages: boolean,
): BillingUsage {
  const instant = useInstantWorkspaceWrites(workspaceId);
  const held = useHeld(workspaceBillingUsageQuery(instant ? workspaceId : undefined));
  const { mutate: readHeldAgain } = useMutation(workspaceBillingUsageRetryMutation());

  const query = useQuery({
    ...billingDailyQuery(workspaceId, month, manages),
    enabled: !instant || month !== undefined,
  });

  // Note that the page opening asks the held read again, so the month drawn at once from a launch before is read afresh beside it.
  useEffect(() => {
    if (instant) readHeldAgain({ workspaceId });
  }, [instant, workspaceId, readHeldAgain]);

  const asked = {
    usage: query.data,
    failed: query.data === undefined && query.isError,
    error: query.error,
    retry: () => void query.refetch(),
  };

  if (!instant) return asked;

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

/** Whether billing is on, as a status answers it; off until one is read. */
export function billingIsLive(status: BillingStatusAnswer | undefined): boolean {
  return status?.live === true;
}

/**
 * Whether the Billing page stands for the workspace: the service answers
 * that billing is on, through the status for an owner or admin, and through
 * the usage by member for a member, whom the status answers only a refusal.
 */
export function useBillingShown(workspace: Workspace | undefined): boolean {
  const manages = workspace !== undefined && managesWorkspace(workspace);
  const { instant, held } = useHeldBilling(workspace?.id, manages);

  const status = useQuery({
    ...billingStatusQuery(workspace?.id ?? ""),
    enabled: manages && !instant,
  });

  const own = useQuery({
    ...billingMembersQuery(workspace?.id ?? ""),
    enabled: workspace !== undefined && !manages,
  });

  return manages ? billingIsLive(instant ? heldValue(held) : status.data) : own.data?.live === true;
}

/**
 * Opens Stripe's page for the workspace a task belongs to, as a refused
 * cloud Start's press does: Checkout to set billing up, or the Customer
 * Portal to manage it. Where the host could not open it, or the task's
 * workspace is not held, Settings › Billing opens instead, which says why
 * and offers the same press.
 */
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
