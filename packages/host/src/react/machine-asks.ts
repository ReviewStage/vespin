import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function machineAsksQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.MACHINE_ASKS,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.MACHINE_ASKS_FOLLOW,
            retry: ACT_KIND.MACHINE_ASKS_RETRY,
            key: undefined,
          },
        },
  );
}
