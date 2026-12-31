import {
  type BrowserTabsPlace,
  browserTabsPlaceId,
  browserTabsPlaceKind,
} from "@repo/features/agent-browser-tab-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function browserTabsQuery(place: BrowserTabsPlace | undefined) {
  return liveReadQuery(
    LIVE_READ.BROWSER_TABS,
    place === undefined
      ? undefined
      : {
          ids: [browserTabsPlaceKind(place), browserTabsPlaceId(place)],
          follow: { kind: ACT_KIND.TASKS_BROWSER_TABS_FOLLOW, key: place },
        },
  );
}
