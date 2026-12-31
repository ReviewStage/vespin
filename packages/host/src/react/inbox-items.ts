import { LIVE_READ } from "@repo/features/live-wire";
import { useCallback } from "react";
import { ACT_KIND } from "../acts.js";
import { useHostActs } from "./host-data.js";
import { liveReadQuery } from "./live-read-query.js";

export function inboxItemsQuery(asked = true) {
  return liveReadQuery(LIVE_READ.INBOX_ITEMS, asked ? { ids: [] } : undefined);
}

export function useInboxItemsRetry(): () => Promise<void> {
  const acts = useHostActs();

  return useCallback(() => acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY](), [acts]);
}
