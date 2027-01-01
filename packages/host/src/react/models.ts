import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function modelsQuery(
  accountId: string | undefined,
  workspaceId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.MODELS,
    accountId === undefined || workspaceId === undefined
      ? undefined
      : {
          ids: [accountId, workspaceId],
          follow: {
            kind: ACT_KIND.AGENTS_MODELS_FOLLOW,
            retry: ACT_KIND.AGENTS_MODELS_RETRY,
            key: { workspaceId },
          },
          ...(rests && { rests }),
        },
  );
}
