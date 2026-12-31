import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { POOL_INDEX, POOL_KIND } from "../pool-rows.js";
import { liveReadQuery } from "./live-read-query.js";

export function readerThreadsQuery(
  accountId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.POOL_ROWS,
    accountId === undefined
      ? undefined
      : {
          ids: [POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, accountId],
          follow: {
            kind: ACT_KIND.POOL_ROWS_FOLLOW,
            retry: ACT_KIND.POOL_ROWS_RETRY,
            key: { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: accountId },
          },
          ...(rests && { rests }),
        },
  );
}
