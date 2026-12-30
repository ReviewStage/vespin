import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function laterQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.LATER,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.LATER_FOLLOW,
            retry: ACT_KIND.LATER_RETRY,
            key: undefined,
          },
        },
  );
}
