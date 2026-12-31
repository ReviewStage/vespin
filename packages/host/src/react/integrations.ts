import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function integrationsQuery(
  workspaceId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.INTEGRATIONS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.INTEGRATIONS_FOLLOW,
            retry: ACT_KIND.INTEGRATIONS_RETRY,
            key: { workspaceId },
          },
          ...(rests && { rests }),
        },
  );
}
