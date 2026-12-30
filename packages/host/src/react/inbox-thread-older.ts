import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function inboxThreadOlderQuery(workspaceId: string | undefined, itemId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.INBOX_THREAD_OLDER,
    workspaceId === undefined || itemId === undefined
      ? undefined
      : {
          ids: [workspaceId, itemId],
          follow: {
            kind: ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW,
            key: { workspaceId, itemId },
          },
        },
  );
}
