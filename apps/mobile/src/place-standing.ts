// place-standing.ts -- the place an iPad's sidebar has standing, and whether the Inbox feed stands alone in its page column, for the root split view.

import { IOS_TAB, type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import { useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { useInboxFeedOn } from "./inbox/use-inbox-feed.js";
import { tabGroupOf } from "./tab-route.js";

/**
 * The place standing, by the route's tab group; while none stands, as under
 * a sheet, the one that stood last, so the column keeps its list; the
 * Inbox turned off gives way to Tasks once its route does (`PlacesSlot`),
 * never under the sheet, whose column changing under it took it away.
 */
export function usePlaceStanding(): IosTab | undefined {
  const here = iosTabOfGroup(tabGroupOf(useSegments()));
  const [kept, keep] = useState(here);

  useEffect(() => {
    if (here !== undefined) keep(here);
  }, [here]);

  return here ?? kept;
}

/**
 * Whether the Inbox feed stands alone in an iPad's page column beside the
 * sidebar (`InboxFeedPage`): its place standing, or standing last under a
 * sheet, with the feed on (`EXPERIMENT.INBOX_FEED`), so the root split view
 * stands its middle column aside at no width while it does.
 */
export function useFeedStandsAlone(): boolean {
  const place = usePlaceStanding();
  const feedOn = useInboxFeedOn();

  return place === IOS_TAB.INBOX && feedOn;
}
