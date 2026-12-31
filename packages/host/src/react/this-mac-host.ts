import { LIVE_READ } from "@repo/features/live-wire";
import { liveReadQuery } from "./live-read-query.js";

export function thisMacHostQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.THIS_MAC_HOST,
    accountId === undefined ? undefined : { ids: [accountId] },
  );
}
