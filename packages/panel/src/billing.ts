import { readerZone } from "@repo/features/date-mention";
import type { DayRange } from "@repo/features/day-range";
import type { ModelProvider } from "@repo/features/models-wire";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions } from "@tanstack/react-query";
import { askAct } from "./act.js";
import { QUERY_ROOT } from "./query-keys.js";

const BILLING_READ_FRESH_MS = 30_000;

function rangeAsked(workspaceId: string, range: DayRange | undefined) {
  const asked = { workspaceId, timeZone: readerZone() };

  return range === undefined ? asked : { ...asked, from: range.from, to: range.to };
}

export function billingTokensQuery(
  workspaceId: string,
  range: DayRange,
  manages: boolean,
  member?: string | undefined,
  provider?: ModelProvider | undefined,
  managerAgentId?: string | undefined,
  includeAgents = true,
) {
  const asked = {
    ...rangeAsked(workspaceId, range),
    ...(member === undefined ? undefined : { userId: member }),
    ...(provider === undefined ? undefined : { provider }),
    ...(managerAgentId === undefined ? undefined : { managerAgentId }),
    ...(includeAgents ? undefined : { includeAgents }),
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
      managerAgentId ?? null,
      includeAgents,
      asked.timeZone,
    ],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_BILLING_TOKENS, asked),
    staleTime: BILLING_READ_FRESH_MS,
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[5] === (member ?? null) &&
      previousQuery?.queryKey[6] === (provider ?? null) &&
      previousQuery?.queryKey[7] === (managerAgentId ?? null) &&
      previousQuery?.queryKey[8] === includeAgents
        ? previousData
        : undefined,
  });
}

export function billingActivityQuery(
  workspaceId: string,
  range: DayRange | undefined,
  manages: boolean,
  member?: string | undefined,
  managerAgentId?: string | undefined,
  includeAgents = true,
) {
  const asked = {
    ...rangeAsked(workspaceId, range),
    ...(member === undefined ? undefined : { userId: member }),
    ...(managerAgentId === undefined ? undefined : { managerAgentId }),
    ...(includeAgents ? undefined : { includeAgents }),
  };

  return queryOptions({
    queryKey: [
      QUERY_ROOT.WORKSPACE_BILLING_ACTIVITY,
      workspaceId,
      range?.from ?? null,
      range?.to ?? null,
      manages,
      member ?? null,
      managerAgentId ?? null,
      includeAgents,
      asked.timeZone,
    ],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_BILLING_ACTIVITY, asked),
    staleTime: BILLING_READ_FRESH_MS,
    retry: false,
    refetchOnWindowFocus: true,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[5] === (member ?? null) &&
      previousQuery?.queryKey[6] === (managerAgentId ?? null) &&
      previousQuery?.queryKey[7] === includeAgents
        ? previousData
        : undefined,
  });
}
