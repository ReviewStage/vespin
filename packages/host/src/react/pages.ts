import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PagePlace } from "@repo/features/page-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function pagesQuery(place: PagePlace | undefined) {
  return liveReadQuery(
    LIVE_READ.PAGES,
    place === undefined
      ? undefined
      : {
          ids:
            "taskId" in place ? [PAGE_OWNER.TASK, place.taskId] : [PAGE_OWNER.AGENT, place.agentId],
          follow: { kind: ACT_KIND.TASKS_PAGES_FOLLOW, key: place },
        },
  );
}
