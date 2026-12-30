import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function hostsQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.HOSTS,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.HOSTS_FOLLOW,
            retry: ACT_KIND.HOSTS_RETRY,
            key: undefined,
          },
        },
  );
}
