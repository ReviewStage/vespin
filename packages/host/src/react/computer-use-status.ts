import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function computerUseStatusQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.COMPUTER_USE_STATUS,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.COMPUTER_USE_STATUS_FOLLOW,
            retry: ACT_KIND.COMPUTER_USE_STATUS_RETRY,
            key: { userId: accountId },
          },
        },
  );
}
