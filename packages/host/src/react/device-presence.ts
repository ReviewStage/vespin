import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function devicePresenceQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.DEVICE_PRESENCE,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.HOSTS_PRESENCE_FOLLOW,
            retry: ACT_KIND.HOSTS_PRESENCE_REFRESH,
            key: undefined,
          },
        },
  );
}
