import { integrationServerOf } from "@repo/features/integration-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function integrationToolsQuery(
  workspaceId: string | undefined,
  name: string,
  { rests }: { readonly rests?: true } = {},
) {
  const server = integrationServerOf(name);

  return liveReadQuery(
    LIVE_READ.INTEGRATION_TOOLS,
    workspaceId === undefined || server === undefined
      ? undefined
      : {
          ids: [workspaceId, name],
          follow: {
            kind: ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW,
            retry: ACT_KIND.INTEGRATIONS_TOOLS_RETRY,
            key: { ...server, workspaceId },
          },
          ...(rests && { rests }),
        },
  );
}
