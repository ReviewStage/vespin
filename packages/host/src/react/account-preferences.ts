import { LIVE_READ } from "@repo/features/live-wire";
import { useCallback } from "react";
import { ACT_KIND } from "../acts.js";
import { useHostActs } from "./host-data.js";
import { liveReadQuery } from "./live-read-query.js";

export function accountPreferencesQuery(
  accountId: string | undefined,
  workspaceId: string | undefined,
) {
  return liveReadQuery(
    LIVE_READ.ACCOUNT_PREFERENCES,
    accountId === undefined || workspaceId === undefined
      ? undefined
      : { ids: [accountId, workspaceId] },
  );
}

export function useAccountPreferencesRetry(): () => Promise<void> {
  const acts = useHostActs();

  return useCallback(() => acts[ACT_KIND.AGENTS_PREFERENCES_RETRY](), [acts]);
}
