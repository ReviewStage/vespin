import { useCallback } from "react";
import { ACT_KIND } from "../acts.js";
import { useHostActs } from "./host-data.js";

export function useInboxItemsRetry(): () => Promise<void> {
  const acts = useHostActs();

  return useCallback(() => acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY](), [acts]);
}
