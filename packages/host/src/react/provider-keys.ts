import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function providerKeysQuery(
  accountId: string | undefined,
  workspaceId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.PROVIDER_KEYS,
    accountId === undefined || workspaceId === undefined
      ? undefined
      : {
          ids: [accountId, workspaceId],
          follow: {
            kind: ACT_KIND.PROVIDER_KEYS_FOLLOW,
            retry: ACT_KIND.PROVIDER_KEYS_RETRY,
            key: { workspaceId },
          },
          ...(rests && { rests }),
        },
  );
}
