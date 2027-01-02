import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function personPageQuery(workspaceId: string | undefined, personId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.PERSON_PAGE,
    workspaceId === undefined || personId === undefined
      ? undefined
      : {
          ids: [workspaceId, personId],
          follow: {
            kind: ACT_KIND.TASKS_PERSON_PAGE_FOLLOW,
            retry: ACT_KIND.TASKS_PERSON_PAGE_RETRY,
            key: { workspaceId, personId },
          },
        },
  );
}
