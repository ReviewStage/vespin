import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function viewChoicesQuery(
  accountId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.VIEW_CHOICES,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.VIEW_CHOICES_FOLLOW,
            retry: ACT_KIND.VIEW_CHOICES_RETRY,
            key: undefined,
          },
          ...(rests && { rests }),
        },
  );
}
